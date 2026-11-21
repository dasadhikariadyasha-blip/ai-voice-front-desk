import {
  AllocationCandidateSummary,
  AllocationExplanation,
  AllocationSettings,
  DiagnosticBooking,
  Phlebotomist,
  SimulatedLocality,
} from '../types/clinic';

export function parseTimeToMinutes(timeStr: string): number {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatRemainingMinutes(minutes: number): string {
  if (minutes <= 0) return 'Shift ended';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m left`;
  if (mins === 0) return `${hrs}h left`;
  return `${hrs}h ${mins}m left`;
}

export function normalizeLocationName(raw: string): string {
  return raw.trim().toLowerCase();
}

export function findLocality(
  locationName: string,
  localities: SimulatedLocality[]
): SimulatedLocality | undefined {
  const needle = normalizeLocationName(locationName);
  if (!needle) return undefined;
  return (
    localities.find((loc) => normalizeLocationName(loc.name) === needle) ??
    localities.find(
      (loc) =>
        needle.includes(normalizeLocationName(loc.name)) ||
        normalizeLocationName(loc.name).includes(needle)
    )
  );
}

export function estimateTravelMinutes(
  fromLocation: string,
  toLocation: string,
  localities: SimulatedLocality[],
  settings: AllocationSettings
): number {
  const fromNorm = normalizeLocationName(fromLocation);
  const toNorm = normalizeLocationName(toLocation);

  if (fromNorm && toNorm && fromNorm === toNorm) {
    return Math.max(4, Math.round(settings.baseDispatchMinutes * 0.6));
  }

  const fromLoc = findLocality(fromLocation, localities);
  const toLoc = findLocality(toLocation, localities);

  if (fromLoc && toLoc) {
    if (fromLoc.id === toLoc.id) {
      return Math.max(4, Math.round(settings.baseDispatchMinutes * 0.6));
    }
    const dx = fromLoc.xKm - toLoc.xKm;
    const dy = fromLoc.yKm - toLoc.yKm;
    const distanceKm = Math.sqrt(dx * dx + dy * dy);
    return Math.max(
      5,
      Math.round(settings.baseDispatchMinutes + distanceKm * settings.travelMinutesPerKm)
    );
  }

  return settings.fallbackInterLocalityMinutes;
}

export function isPreferredZone(
  phlebotomist: Phlebotomist,
  targetLocality: string
): boolean {
  const targetNorm = normalizeLocationName(targetLocality);
  if (!targetNorm) return false;
  return phlebotomist.assignedZones.some((zone) => {
    const zNorm = normalizeLocationName(zone);
    return zNorm === targetNorm || targetNorm.includes(zNorm) || zNorm.includes(targetNorm);
  });
}

export interface PhlebotomistScheduleSnapshot {
  phlebotomist: Phlebotomist;
  assignedBookingsToday: DiagnosticBooking[];
  nextAssignment: DiagnosticBooking | null;
  expectedAvailableAt: string;
  remainingShiftMinutes: number;
}

export function getPhlebotomistScheduleSnapshot(
  phlebotomist: Phlebotomist,
  bookings: DiagnosticBooking[],
  targetDate: string,
  settings: AllocationSettings
): PhlebotomistScheduleSnapshot {
  const nowMinutes = parseTimeToMinutes(settings.simulatedCurrentTime);
  const shiftEndMinutes = parseTimeToMinutes(phlebotomist.shiftEnd);
  const remainingShiftMinutes =
    phlebotomist.status === 'Off Duty'
      ? Math.max(0, shiftEndMinutes - Math.max(nowMinutes, parseTimeToMinutes(phlebotomist.shiftStart)))
      : Math.max(0, shiftEndMinutes - nowMinutes);

  const assignedBookingsToday = bookings
    .filter(
      (b) =>
        b.phlebotomistId === phlebotomist.id &&
        b.date === targetDate &&
        b.collectionMode === 'Home Collection' &&
        b.status !== 'Cancelled'
    )
    .sort((a, b) => parseTimeToMinutes(a.timeSlot) - parseTimeToMinutes(b.timeSlot));

  const upcomingBookings = assignedBookingsToday.filter(
    (b) => b.status === 'Booked' && b.id !== phlebotomist.activeBookingId
  );

  const nextAssignment =
    upcomingBookings.find(
      (b) => parseTimeToMinutes(b.timeSlot) >= nowMinutes
    ) ??
    upcomingBookings[0] ??
    null;

  let expectedAvailableAt = phlebotomist.expectedAvailableAt;
  if (phlebotomist.status === 'Available') {
    expectedAvailableAt = formatMinutesToTime(
      Math.max(nowMinutes, parseTimeToMinutes(phlebotomist.shiftStart))
    );
  } else if (phlebotomist.status === 'Off Duty') {
    expectedAvailableAt = phlebotomist.shiftStart;
  }

  return {
    phlebotomist,
    assignedBookingsToday,
    nextAssignment,
    expectedAvailableAt,
    remainingShiftMinutes,
  };
}

export interface EvaluateAllocationInput {
  date: string;
  timeSlot: string;
  targetLocality: string;
  bookings: DiagnosticBooking[];
  phlebotomists: Phlebotomist[];
  localities: SimulatedLocality[];
  settings: AllocationSettings;
  excludeBookingId?: string;
  mode?: 'Auto' | 'Manual' | 'Rescheduled';
}

export function evaluateHomeCollectionAllocation({
  date,
  timeSlot,
  targetLocality,
  bookings,
  phlebotomists,
  localities,
  settings,
  excludeBookingId,
  mode = 'Auto',
}: EvaluateAllocationInput): AllocationExplanation {
  const requestedStart = parseTimeToMinutes(timeSlot);
  const slotBlockMinutes =
    settings.collectionDurationMinutes + settings.turnaroundBufferMinutes;
  const requestedEnd = requestedStart + slotBlockMinutes;
  const nowMinutes = parseTimeToMinutes(settings.simulatedCurrentTime);

  const candidates: AllocationCandidateSummary[] = phlebotomists.map((phleb) => {
    const shiftStart = parseTimeToMinutes(phleb.shiftStart);
    const shiftEnd = parseTimeToMinutes(phleb.shiftEnd);
    const preferredMatch = isPreferredZone(phleb, targetLocality);

    const staffBookings = bookings
      .filter(
        (b) =>
          b.id !== excludeBookingId &&
          b.phlebotomistId === phleb.id &&
          b.date === date &&
          b.collectionMode === 'Home Collection' &&
          b.status !== 'Cancelled'
      )
      .sort((a, b) => parseTimeToMinutes(a.timeSlot) - parseTimeToMinutes(b.timeSlot));

    const activeUpcoming = staffBookings.filter((b) => b.status === 'Booked');
    const assignedCount = staffBookings.length;

    const readyMinutes =
      phleb.status === 'Available'
        ? Math.max(nowMinutes, shiftStart)
        : Math.max(nowMinutes, parseTimeToMinutes(phleb.expectedAvailableAt));

    const expectedAvailableStr =
      phleb.status === 'Off Duty'
        ? phleb.shiftStart
        : formatMinutesToTime(readyMinutes);

    // 1. Duty status check
    if (phleb.status === 'Off Duty') {
      const fallbackTravel = estimateTravelMinutes(
        phleb.currentLocation,
        targetLocality,
        localities,
        settings
      );
      return {
        phlebotomistId: phleb.id,
        phlebotomistName: phleb.name,
        feasible: false,
        estimatedTravelMinutes: fallbackTravel,
        originLocation: phleb.currentLocation,
        expectedAvailableAt: expectedAvailableStr,
        assignedCount,
        preferredZoneMatch: preferredMatch,
        score: Number.POSITIVE_INFINITY,
        reason: `Off Duty (shift ${phleb.shiftStart} – ${phleb.shiftEnd}).`,
      };
    }

    // 2. Shift boundary check
    if (
      requestedStart < shiftStart ||
      requestedStart + settings.collectionDurationMinutes > shiftEnd
    ) {
      const fallbackTravel = estimateTravelMinutes(
        phleb.currentLocation,
        targetLocality,
        localities,
        settings
      );
      return {
        phlebotomistId: phleb.id,
        phlebotomistName: phleb.name,
        feasible: false,
        estimatedTravelMinutes: fallbackTravel,
        originLocation: phleb.currentLocation,
        expectedAvailableAt: expectedAvailableStr,
        assignedCount,
        preferredZoneMatch: preferredMatch,
        score: Number.POSITIVE_INFINITY,
        reason: `Requested slot (${timeSlot}) falls outside remaining shift hours (${phleb.shiftStart} – ${phleb.shiftEnd}).`,
      };
    }

    // 3. Indicative zone check only if cross-zone allocation was explicitly turned off in settings
    if (!settings.allowCrossZoneAllocation && !preferredMatch) {
      const fallbackTravel = estimateTravelMinutes(
        phleb.currentLocation,
        targetLocality,
        localities,
        settings
      );
      return {
        phlebotomistId: phleb.id,
        phlebotomistName: phleb.name,
        feasible: false,
        estimatedTravelMinutes: fallbackTravel,
        originLocation: phleb.currentLocation,
        expectedAvailableAt: expectedAvailableStr,
        assignedCount,
        preferredZoneMatch: false,
        score: Number.POSITIVE_INFINITY,
        reason: `Cross-zone allocation disabled in settings; ${targetLocality} is outside preferred areas.`,
      };
    }

    // 4. Direct overlap check with existing scheduled bookings
    for (const existing of activeUpcoming) {
      const exStart = parseTimeToMinutes(existing.timeSlot);
      const exEnd = exStart + slotBlockMinutes;
      if (requestedStart < exEnd && requestedEnd > exStart) {
        const travelFromEx = estimateTravelMinutes(
          existing.locality || existing.address,
          targetLocality,
          localities,
          settings
        );
        return {
          phlebotomistId: phleb.id,
          phlebotomistName: phleb.name,
          feasible: false,
          estimatedTravelMinutes: travelFromEx,
          originLocation: existing.locality || phleb.currentLocation,
          expectedAvailableAt: expectedAvailableStr,
          assignedCount,
          preferredZoneMatch: preferredMatch,
          score: Number.POSITIVE_INFINITY,
          reason: `Overlaps existing booking ${existing.bookingCode} (${existing.timeSlot} in ${existing.locality || existing.address}).`,
        };
      }
    }

    // 5. Preceding booking or current-location travel feasibility
    const precedingBooking = [...activeUpcoming]
      .reverse()
      .find((b) => parseTimeToMinutes(b.timeSlot) + slotBlockMinutes <= requestedStart);

    const originLocation = precedingBooking
      ? precedingBooking.locality || precedingBooking.address
      : phleb.currentLocation;

    const earliestDeparture = precedingBooking
      ? Math.max(
          readyMinutes,
          parseTimeToMinutes(precedingBooking.timeSlot) + slotBlockMinutes
        )
      : readyMinutes;

    const travelMinutes = estimateTravelMinutes(
      originLocation,
      targetLocality,
      localities,
      settings
    );

    const estimatedArrival = earliestDeparture + travelMinutes;

    if (estimatedArrival > requestedStart) {
      return {
        phlebotomistId: phleb.id,
        phlebotomistName: phleb.name,
        feasible: false,
        estimatedTravelMinutes: travelMinutes,
        originLocation,
        expectedAvailableAt: expectedAvailableStr,
        assignedCount,
        preferredZoneMatch: preferredMatch,
        score: Number.POSITIVE_INFINITY,
        reason: `Cannot reach ${targetLocality} by ${timeSlot}: free at ${formatMinutesToTime(earliestDeparture)} from ${originLocation} + ${travelMinutes}m travel arrives ${formatMinutesToTime(estimatedArrival)}.`,
      };
    }

    // 6. Subsequent confirmed booking travel feasibility
    const nextBooking = activeUpcoming.find(
      (b) => parseTimeToMinutes(b.timeSlot) >= requestedEnd
    );

    if (nextBooking) {
      const nextStart = parseTimeToMinutes(nextBooking.timeSlot);
      const nextLocality = nextBooking.locality || nextBooking.address;
      const travelToNext = estimateTravelMinutes(
        targetLocality,
        nextLocality,
        localities,
        settings
      );
      const arrivalAtNext = requestedEnd + travelToNext;
      if (arrivalAtNext > nextStart) {
        return {
          phlebotomistId: phleb.id,
          phlebotomistName: phleb.name,
          feasible: false,
          estimatedTravelMinutes: travelMinutes,
          originLocation,
          expectedAvailableAt: expectedAvailableStr,
          assignedCount,
          preferredZoneMatch: preferredMatch,
          score: Number.POSITIVE_INFINITY,
          reason: `Would delay confirmed booking ${nextBooking.bookingCode} (${nextBooking.timeSlot} in ${nextLocality}; needs ${travelToNext}m travel after collection).`,
        };
      }
    }

    // 7. Compute balanced priority score (lower is better)
    const zoneBonus = preferredMatch ? settings.preferredZoneBonusPoints : 0;
    const score = Number(
      (
        travelMinutes * settings.travelTimeWeight +
        assignedCount * settings.workloadBalanceWeight -
        zoneBonus
      ).toFixed(1)
    );

    const notes: string[] = [
      `${travelMinutes}m est. travel from ${originLocation}`,
      `ready by ${formatMinutesToTime(earliestDeparture)}`,
      `${assignedCount} booking${assignedCount === 1 ? '' : 's'} today`,
    ];
    if (preferredMatch) {
      notes.push('preferred area match');
    } else {
      notes.push('cross-area coverage');
    }

    return {
      phlebotomistId: phleb.id,
      phlebotomistName: phleb.name,
      feasible: true,
      estimatedTravelMinutes: travelMinutes,
      originLocation,
      expectedAvailableAt: expectedAvailableStr,
      assignedCount,
      preferredZoneMatch: preferredMatch,
      score,
      reason: `Feasible: ${notes.join(', ')}.`,
    };
  });

  const feasibleCandidates = candidates
    .filter((c) => c.feasible)
    .sort((a, b) => a.score - b.score);

  const selected = feasibleCandidates[0] ?? null;
  const skippedCount = candidates.filter((c) => !c.feasible).length;

  let summary: string;
  if (selected) {
    const runnerUp = feasibleCandidates[1];
    const comparison = runnerUp
      ? ` Ranked ahead of ${runnerUp.phlebotomistName} (${runnerUp.estimatedTravelMinutes}m travel, ${runnerUp.assignedCount} bookings).`
      : skippedCount > 0
      ? ` ${skippedCount} other staff unavailable due to shift/schedule constraints.`
      : '';
    summary = `Selected ${selected.phlebotomistName} (${selected.estimatedTravelMinutes} min estimated travel from ${selected.originLocation}, ${selected.assignedCount} assigned bookings, ${selected.preferredZoneMatch ? 'preferred service area' : 'cross-area dispatch'}).${comparison}`;
  } else {
    summary = `No phlebotomist can realistically complete ${targetLocality} at ${timeSlot} without overlapping confirmed bookings or exceeding shift hours.`;
  }

  return {
    mode,
    selectedPhlebotomistId: selected?.phlebotomistId ?? null,
    selectedPhlebotomistName: selected?.phlebotomistName ?? 'Unassigned',
    targetLocality,
    targetTimeSlot: timeSlot,
    estimatedTravelMinutes: selected?.estimatedTravelMinutes ?? 0,
    summary,
    evaluatedAt: settings.simulatedCurrentTime,
    candidates: [...feasibleCandidates, ...candidates.filter((c) => !c.feasible)],
  };
}

export interface EarlierRescheduleProposal {
  feasible: boolean;
  requestedTimeSlot: string;
  proposedTimeSlot: string | null;
  allocation: AllocationExplanation | null;
  summary: string;
  checkedSlots: string[];
}

export function findEarlierRescheduleProposal(
  booking: DiagnosticBooking,
  requestedTimeSlot: string,
  bookings: DiagnosticBooking[],
  phlebotomists: Phlebotomist[],
  localities: SimulatedLocality[],
  settings: AllocationSettings
): EarlierRescheduleProposal {
  const currentSlotMin = parseTimeToMinutes(booking.timeSlot);
  const requestedMin = parseTimeToMinutes(requestedTimeSlot);
  const nowMin = parseTimeToMinutes(settings.simulatedCurrentTime);
  const targetLocality = booking.locality || booking.address;

  if (requestedMin >= currentSlotMin) {
    return {
      feasible: false,
      requestedTimeSlot,
      proposedTimeSlot: null,
      allocation: null,
      summary: `Requested time (${requestedTimeSlot}) is not earlier than current slot (${booking.timeSlot}).`,
      checkedSlots: [],
    };
  }

  // Try exact requested slot first, then step forward in 15-minute increments up to current slot - 15m
  const candidateSlots: string[] = [];
  const startMin = Math.max(nowMin + 5, requestedMin);

  for (let m = startMin; m < currentSlotMin; m += 15) {
    candidateSlots.push(formatMinutesToTime(m));
  }

  if (candidateSlots.length === 0) {
    return {
      feasible: false,
      requestedTimeSlot,
      proposedTimeSlot: null,
      allocation: null,
      summary: `No earlier collection slots remain before ${booking.timeSlot} relative to current simulated time (${settings.simulatedCurrentTime}).`,
      checkedSlots: [],
    };
  }

  for (const slot of candidateSlots) {
    const evaluation = evaluateHomeCollectionAllocation({
      date: booking.date,
      timeSlot: slot,
      targetLocality,
      bookings,
      phlebotomists,
      localities,
      settings,
      excludeBookingId: booking.id,
      mode: 'Rescheduled',
    });

    if (evaluation.selectedPhlebotomistId) {
      const reassigned =
        evaluation.selectedPhlebotomistId !== booking.phlebotomistId;
      const prefix =
        slot === requestedTimeSlot
          ? `Earlier slot ${slot} confirmed.`
          : `Requested ${requestedTimeSlot} unavailable; earliest feasible slot is ${slot}.`;
      const staffNote = reassigned
        ? ` Reassigned to ${evaluation.selectedPhlebotomistName} without disrupting other confirmed bookings.`
        : ` Kept with ${evaluation.selectedPhlebotomistName} without disrupting other confirmed bookings.`;

      return {
        feasible: true,
        requestedTimeSlot,
        proposedTimeSlot: slot,
        allocation: {
          ...evaluation,
          summary: `${prefix}${staffNote} ${evaluation.summary}`,
        },
        summary: `${prefix}${staffNote}`,
        checkedSlots: candidateSlots,
      };
    }
  }

  // Show the evaluation for the requested slot so receptionists can see why every candidate was blocked
  const fallbackEval = evaluateHomeCollectionAllocation({
    date: booking.date,
    timeSlot: candidateSlots[0],
    targetLocality,
    bookings,
    phlebotomists,
    localities,
    settings,
    excludeBookingId: booking.id,
    mode: 'Rescheduled',
  });

  return {
    feasible: false,
    requestedTimeSlot,
    proposedTimeSlot: null,
    allocation: fallbackEval,
    summary: `No earlier slot before ${booking.timeSlot} is feasible without disrupting confirmed bookings or exceeding travel/shift constraints. Existing booking remains unchanged.`,
    checkedSlots: candidateSlots,
  };
}

export interface NextAssignmentCandidate {
  bookingId: string;
  bookingCode: string;
  timeSlot: string;
  locality: string;
  feasible: boolean;
  travelMinutes: number;
  estimatedArrivalAt: string;
  score: number;
  reason: string;
}

export interface NextAssignmentResult {
  assignedBooking: DiagnosticBooking | null;
  estimatedTravelMinutes: number;
  estimatedArrivalAt: string | null;
  explanation: AllocationExplanation | null;
  summary: string;
  candidates: NextAssignmentCandidate[];
}

export function evaluateNextAssignmentForPhlebotomist(params: {
  phlebotomist: Phlebotomist;
  completedBookingId: string;
  lastConfirmedLocation: string;
  completedAtTime: string;
  date: string;
  bookings: DiagnosticBooking[];
  localities: SimulatedLocality[];
  settings: AllocationSettings;
}): NextAssignmentResult {
  const {
    phlebotomist,
    completedBookingId,
    lastConfirmedLocation,
    completedAtTime,
    date,
    bookings,
    localities,
    settings,
  } = params;

  const shiftStart = parseTimeToMinutes(phlebotomist.shiftStart);
  const shiftEnd = parseTimeToMinutes(phlebotomist.shiftEnd);
  const completedMin = parseTimeToMinutes(completedAtTime);
  const readyToDepartMin = Math.max(
    completedMin + settings.turnaroundBufferMinutes,
    shiftStart
  );
  const slotBlockMinutes =
    settings.collectionDurationMinutes + settings.turnaroundBufferMinutes;

  // Consider all pending Home Collection bookings on date that are unassigned or already queued for this phlebotomist
  const pendingBookings = bookings
    .filter(
      (b) =>
        b.id !== completedBookingId &&
        b.date === date &&
        b.collectionMode === 'Home Collection' &&
        b.status === 'Booked' &&
        (b.phlebotomistId === null || b.phlebotomistId === phlebotomist.id)
    )
    .sort((a, b) => parseTimeToMinutes(a.timeSlot) - parseTimeToMinutes(b.timeSlot));

  if (pendingBookings.length === 0) {
    return {
      assignedBooking: null,
      estimatedTravelMinutes: 0,
      estimatedArrivalAt: null,
      explanation: null,
      summary: `No pending home collection bookings remain. ${phlebotomist.name} marked Available at ${lastConfirmedLocation}.`,
      candidates: [],
    };
  }

  // Confirmed bookings already held by this phlebotomist
  const existingCommitments = bookings
    .filter(
      (b) =>
        b.id !== completedBookingId &&
        b.date === date &&
        b.collectionMode === 'Home Collection' &&
        b.status === 'Booked' &&
        b.phlebotomistId === phlebotomist.id
    )
    .sort((a, b) => parseTimeToMinutes(a.timeSlot) - parseTimeToMinutes(b.timeSlot));

  const candidates: NextAssignmentCandidate[] = pendingBookings.map((booking) => {
    const targetLocality = booking.locality || booking.address;
    const slotStartMin = parseTimeToMinutes(booking.timeSlot);
    const slotEndMin = slotStartMin + slotBlockMinutes;
    const travelMinutes = estimateTravelMinutes(
      lastConfirmedLocation,
      targetLocality,
      localities,
      settings
    );
    const arrivalMin = readyToDepartMin + travelMinutes;
    const arrivalStr = formatMinutesToTime(arrivalMin);

    if (slotStartMin < shiftStart || slotStartMin + settings.collectionDurationMinutes > shiftEnd) {
      return {
        bookingId: booking.id,
        bookingCode: booking.bookingCode,
        timeSlot: booking.timeSlot,
        locality: targetLocality,
        feasible: false,
        travelMinutes,
        estimatedArrivalAt: arrivalStr,
        score: Number.POSITIVE_INFINITY,
        reason: `Outside remaining shift hours (${phlebotomist.shiftStart} – ${phlebotomist.shiftEnd}).`,
      };
    }

    if (arrivalMin > slotStartMin) {
      return {
        bookingId: booking.id,
        bookingCode: booking.bookingCode,
        timeSlot: booking.timeSlot,
        locality: targetLocality,
        feasible: false,
        travelMinutes,
        estimatedArrivalAt: arrivalStr,
        score: Number.POSITIVE_INFINITY,
        reason: `Travel from ${lastConfirmedLocation} (${travelMinutes}m + ${settings.turnaroundBufferMinutes}m buffer) arrives at ${arrivalStr}, after ${booking.timeSlot} slot.`,
      };
    }

    if (!settings.allowCrossZoneAllocation && !isPreferredZone(phlebotomist, targetLocality)) {
      return {
        bookingId: booking.id,
        bookingCode: booking.bookingCode,
        timeSlot: booking.timeSlot,
        locality: targetLocality,
        feasible: false,
        travelMinutes,
        estimatedArrivalAt: arrivalStr,
        score: Number.POSITIVE_INFINITY,
        reason: `Cross-area dispatch disabled; ${targetLocality} is outside preferred areas.`,
      };
    }

    // Check against other confirmed commitments held by this phlebotomist
    const conflictingCommitment = existingCommitments.find((c) => {
      if (c.id === booking.id) return false;
      const cStart = parseTimeToMinutes(c.timeSlot);
      const cEnd = cStart + slotBlockMinutes;
      if (slotStartMin < cEnd && slotEndMin > cStart) return true;
      if (cStart >= slotEndMin) {
        const travelToOther = estimateTravelMinutes(
          targetLocality,
          c.locality || c.address,
          localities,
          settings
        );
        return slotEndMin + travelToOther > cStart;
      }
      if (slotStartMin >= cEnd) {
        const travelFromOther = estimateTravelMinutes(
          c.locality || c.address,
          targetLocality,
          localities,
          settings
        );
        return cEnd + travelFromOther > slotStartMin;
      }
      return false;
    });

    if (conflictingCommitment) {
      return {
        bookingId: booking.id,
        bookingCode: booking.bookingCode,
        timeSlot: booking.timeSlot,
        locality: targetLocality,
        feasible: false,
        travelMinutes,
        estimatedArrivalAt: arrivalStr,
        score: Number.POSITIVE_INFINITY,
        reason: `Conflicts with confirmed booking ${conflictingCommitment.bookingCode} (${conflictingCommitment.timeSlot}).`,
      };
    }

    const preferredMatch = isPreferredZone(phlebotomist, targetLocality);
    const waitPenalty = Math.max(0, slotStartMin - arrivalMin) * 0.25;
    const assignedBonus = booking.phlebotomistId === phlebotomist.id ? 6 : 0;
    const zoneBonus = preferredMatch ? settings.preferredZoneBonusPoints : 0;

    const score = Number(
      (
        travelMinutes * settings.travelTimeWeight +
        waitPenalty -
        zoneBonus -
        assignedBonus
      ).toFixed(1)
    );

    return {
      bookingId: booking.id,
      bookingCode: booking.bookingCode,
      timeSlot: booking.timeSlot,
      locality: targetLocality,
      feasible: true,
      travelMinutes,
      estimatedArrivalAt: arrivalStr,
      score,
      reason: `Feasible: ${travelMinutes}m travel from ${lastConfirmedLocation} (arrives ${arrivalStr} for ${booking.timeSlot}), ${preferredMatch ? 'preferred area' : 'cross-area dispatch'}.`,
    };
  });

  const feasible = candidates
    .filter((c) => c.feasible)
    .sort((a, b) => a.score - b.score);

  const best = feasible[0] ?? null;
  if (!best) {
    return {
      assignedBooking: null,
      estimatedTravelMinutes: 0,
      estimatedArrivalAt: null,
      explanation: null,
      summary: `Evaluated ${pendingBookings.length} pending booking(s), but none fit remaining shift hours or travel windows without conflict. ${phlebotomist.name} marked Available.`,
      candidates,
    };
  }

  const chosenBooking =
    pendingBookings.find((b) => b.id === best.bookingId) ?? null;

  const explanation: AllocationExplanation = {
    mode: 'Auto',
    selectedPhlebotomistId: phlebotomist.id,
    selectedPhlebotomistName: phlebotomist.name,
    targetLocality: best.locality,
    targetTimeSlot: best.timeSlot,
    estimatedTravelMinutes: best.travelMinutes,
    summary: `Next assignment ${best.bookingCode} (${best.timeSlot} in ${best.locality}) selected after collection completion at ${lastConfirmedLocation} (${best.travelMinutes}m est. travel, zero commitment overlap).`,
    evaluatedAt: completedAtTime,
    candidates: [
      {
        phlebotomistId: phlebotomist.id,
        phlebotomistName: phlebotomist.name,
        feasible: true,
        estimatedTravelMinutes: best.travelMinutes,
        originLocation: lastConfirmedLocation,
        expectedAvailableAt: formatMinutesToTime(readyToDepartMin),
        assignedCount: existingCommitments.length,
        preferredZoneMatch: isPreferredZone(phlebotomist, best.locality),
        score: best.score,
        reason: best.reason,
      },
    ],
  };

  return {
    assignedBooking: chosenBooking,
    estimatedTravelMinutes: best.travelMinutes,
    estimatedArrivalAt: best.estimatedArrivalAt,
    explanation,
    summary: explanation.summary,
    candidates,
  };
}

