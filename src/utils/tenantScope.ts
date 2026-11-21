import {
  DEFAULT_ALLOCATION_SETTINGS,
  DEFAULT_APPOINTMENT_SETTINGS,
} from '../data/seedData';
import {
  BackendTenantContext,
  ClinicBranch,
  ClinicState,
  ClinicTenant,
  PlatformState,
  TenantSettingsRecord,
} from '../types/clinic';

/**
 * Centralized tenant-scoped projection helper.
 *
 * SECURITY NOTE:
 * In this browser-only prototype, tenant isolation is demonstrated in client state.
 * Production deployments MUST NOT rely on frontend filtering. Every API endpoint
 * and database query must resolve a verified `BackendTenantContext` from server-side
 * authentication claims and enforce `clinic_id` / `branch_id` isolation via
 * Row-Level Security (RLS) and server-side authorization checks.
 */
export function projectClinicState(platform: PlatformState): ClinicState {
  const clinic: ClinicTenant =
    platform.clinics.find((c) => c.id === platform.activeClinicId) ??
    platform.clinics[0];

  const clinicId = clinic.id;
  const clinicBranches = platform.branches.filter(
    (b) => b.clinicId === clinicId
  );

  const resolvedActiveBranchId: string | 'ALL' =
    platform.activeBranchId !== 'ALL' &&
    clinicBranches.some((b) => b.id === platform.activeBranchId)
      ? platform.activeBranchId
      : 'ALL';

  const activeBranch: ClinicBranch | null =
    resolvedActiveBranchId === 'ALL'
      ? null
      : clinicBranches.find((b) => b.id === resolvedActiveBranchId) ?? null;

  const primaryBranch =
    clinicBranches.find((b) => b.isPrimary) ?? clinicBranches[0] ?? null;

  const tenantSettings: TenantSettingsRecord = platform.clinicSettingsByTenant[
    clinicId
  ] ?? {
    clinicId,
    appointmentSettings: {
      ...DEFAULT_APPOINTMENT_SETTINGS,
      homeCollectionEnabled:
        clinic.capabilities.diagnosticTests &&
        clinic.capabilities.homeSampleCollection,
    },
    allocationSettings: { ...DEFAULT_ALLOCATION_SETTINGS },
    simulatedLocalities: primaryBranch
      ? [
          {
            id: `loc-${clinicId}-1`,
            name: primaryBranch.locality || clinic.city || 'Main Centre',
            xKm: 0,
            yKm: 0,
          },
        ]
      : [],
  };

  const conversationConfig = platform.conversationConfigs.find(
    (cfg) =>
      cfg.clinicId === clinicId &&
      (resolvedActiveBranchId === 'ALL'
        ? cfg.branchId === null
        : cfg.branchId === resolvedActiveBranchId)
  ) ??
    platform.conversationConfigs.find((cfg) => cfg.clinicId === clinicId) ?? {
      id: `conv-${clinicId}`,
      clinicId,
      branchId: null,
      deskDisplayName: `${clinic.name} Front Desk`,
      supportedLanguages: ['English', 'Hindi'],
      greetingPrompt: `Namaste, welcome to ${clinic.name}. How may we help you today?`,
      afterHoursMessage: `${clinic.name} reception is currently closed. Please reach out during operating hours.`,
      escalationPhone: clinic.contactPhone,
      sendBookingSummary: true,
    };

  const branchMatches = (recordBranchId: string) =>
    resolvedActiveBranchId === 'ALL' || recordBranchId === resolvedActiveBranchId;

  const users = (platform.users ?? []).filter(
    (u) =>
      u.clinicId === clinicId &&
      (resolvedActiveBranchId === 'ALL' ||
        u.branchIds.length === 0 ||
        u.branchIds.includes(resolvedActiveBranchId))
  );
  const doctors = platform.doctors.filter(
    (d) => d.clinicId === clinicId && branchMatches(d.branchId)
  );
  const patients = platform.patients.filter(
    (p) => p.clinicId === clinicId && branchMatches(p.primaryBranchId)
  );
  const appointments = platform.appointments.filter(
    (a) => a.clinicId === clinicId && branchMatches(a.branchId)
  );
  const diagnosticCatalog = platform.diagnosticCatalog.filter(
    (item) =>
      item.clinicId === clinicId &&
      (resolvedActiveBranchId === 'ALL' ||
        item.branchIds.length === 0 ||
        item.branchIds.includes(resolvedActiveBranchId))
  );
  const diagnosticBookings = platform.diagnosticBookings.filter(
    (b) => b.clinicId === clinicId && branchMatches(b.branchId)
  );
  const phlebotomists = platform.phlebotomists.filter(
    (p) => p.clinicId === clinicId && branchMatches(p.branchId)
  );
  const importBatches = (platform.importBatches ?? []).filter(
    (batch) => batch.clinicId === clinicId && branchMatches(batch.branchId)
  );
  const softwareMigrationRequests = (
    platform.softwareMigrationRequests ?? []
  ).filter((req) => req.clinicId === clinicId && branchMatches(req.branchId));

  const integrationConfig =
    (platform.clinicIntegrations ?? []).find(
      (cfg) => cfg.clinicId === clinicId
    ) ?? null;

  const externalPatientMappings = (
    platform.externalPatientMappings ?? []
  ).filter((m) => m.clinicId === clinicId && branchMatches(m.branchId));

  const integrationLogs = (platform.integrationLogs ?? []).filter(
    (log) => log.clinicId === clinicId
  );

  const integrationHandovers = (platform.integrationHandovers ?? []).filter(
    (h) => h.clinicId === clinicId && branchMatches(h.branchId)
  );

  const automationLogs = (platform.automationLogs ?? []).filter(
    (log) =>
      log.clinicId === clinicId &&
      (resolvedActiveBranchId === 'ALL' ||
        !log.branchId ||
        log.branchId === resolvedActiveBranchId)
  );

  const effectiveBranch = activeBranch ?? primaryBranch;

  const profile = {
    name: clinic.name,
    branchLabel:
      activeBranch?.name ??
      (clinicBranches.length > 1
        ? `All ${clinicBranches.length} Branches`
        : primaryBranch?.name ?? clinic.city),
    centreCode: effectiveBranch?.code ?? clinic.code,
    phone: effectiveBranch?.phone ?? clinic.contactPhone,
    email: clinic.contactEmail,
    address: effectiveBranch?.address ?? clinic.address,
    city: effectiveBranch?.city ?? clinic.city,
    pincode: effectiveBranch?.pincode ?? clinic.pincode,
    registrationNumber: clinic.registrationNumber,
  };

  const workingHours =
    activeBranch?.operatingHours ??
    primaryBranch?.operatingHours ??
    clinic.operatingHours;

  return {
    clinic,
    branches: clinicBranches,
    users,
    activeBranchId: resolvedActiveBranchId,
    activeBranch,
    profile,
    workingHours,
    appointmentSettings: {
      ...tenantSettings.appointmentSettings,
      homeCollectionEnabled:
        clinic.capabilities.diagnosticTests &&
        clinic.capabilities.homeSampleCollection &&
        (activeBranch ? activeBranch.homeCollectionAvailable : true) &&
        tenantSettings.appointmentSettings.homeCollectionEnabled,
    },
    allocationSettings: tenantSettings.allocationSettings,
    simulatedLocalities: tenantSettings.simulatedLocalities,
    conversationConfig,
    doctors,
    patients,
    appointments,
    diagnosticCatalog,
    diagnosticBookings,
    phlebotomists,
    importBatches,
    softwareMigrationRequests,
    integrationConfig,
    externalPatientMappings,
    integrationLogs,
    integrationHandovers,
    automationLogs,
  };
}

export function belongsToClinic<T extends { clinicId: string }>(
  record: T | undefined | null,
  clinicId: string
): record is T {
  return Boolean(record && record.clinicId === clinicId);
}

/**
 * Helper illustrating the server-side authorization boundary check expected in production.
 */
export function assertTenantBoundary(
  context: BackendTenantContext,
  targetClinicId: string,
  targetBranchId?: string
): boolean {
  if (context.tenantClinicId !== targetClinicId) return false;
  if (
    targetBranchId &&
    context.allowedBranchIds !== 'ALL' &&
    !context.allowedBranchIds.includes(targetBranchId)
  ) {
    return false;
  }
  return true;
}
