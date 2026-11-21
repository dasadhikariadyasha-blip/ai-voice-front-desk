import { WorkingDayConfig } from '../types/clinic';

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function generateTimeSlots(
  startTime: string,
  endTime: string,
  slotDurationMinutes: number,
  bufferMinutes = 0
): string[] {
  const [startH, startM] = startTime.split(':').map(Number);
  const [endH, endM] = endTime.split(':').map(Number);

  if (
    Number.isNaN(startH) ||
    Number.isNaN(startM) ||
    Number.isNaN(endH) ||
    Number.isNaN(endM)
  ) {
    return ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30'];
  }

  const startTotal = startH * 60 + startM;
  const endTotal = endH * 60 + endM;
  const step = Math.max(5, slotDurationMinutes + bufferMinutes);

  const slots: string[] = [];
  for (let current = startTotal; current + slotDurationMinutes <= endTotal; current += step) {
    const hh = String(Math.floor(current / 60)).padStart(2, '0');
    const mm = String(current % 60).padStart(2, '0');
    slots.push(`${hh}:${mm}`);
  }
  return slots;
}

export function getTodayWorkingConfig(
  workingHours: WorkingDayConfig[]
): WorkingDayConfig | undefined {
  const dayNames = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];
  const todayName = dayNames[new Date().getDay()];
  return workingHours.find((item) => item.day === todayName);
}
