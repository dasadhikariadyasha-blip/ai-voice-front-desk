import React, { useMemo, useState } from 'react';
import { Search, Stethoscope } from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { Modal } from '../../components/common/Modal';
import { StatusText } from '../../components/common/StatusText';
import { useClinic } from '../../context/ClinicContext';
import { DayOfWeek, Doctor, DoctorStatus } from '../../types/clinic';
import { formatInr } from '../../utils/formatters';

const ALL_DAYS: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

export function DoctorsPage() {
  const { state, addDoctor, updateDoctor, updateDoctorStatus } = useClinic();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDoctor, setEditingDoctor] = useState<Doctor | null>(null);

  const defaultBranchId =
    state.activeBranch?.id ??
    state.branches.find((b) => b.isPrimary)?.id ??
    state.branches[0]?.id ??
    '';

  const branchMap = useMemo(
    () => new Map(state.branches.map((b) => [b.id, b])),
    [state.branches]
  );

  const [formState, setFormState] = useState<{
    branchId: string;
    name: string;
    qualification: string;
    specialization: string;
    consultationFeeInr: string;
    roomNumber: string;
    workingDays: DayOfWeek[];
    opdStartTime: string;
    opdEndTime: string;
    slotDurationMinutes: string;
    status: DoctorStatus;
    phone: string;
  }>({
    branchId: defaultBranchId,
    name: '',
    qualification: 'MBBS, MD',
    specialization: 'General Physician',
    consultationFeeInr: '600',
    roomNumber: 'OPD 103',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    opdStartTime: '09:30',
    opdEndTime: '17:30',
    slotDurationMinutes: String(state.appointmentSettings.slotDurationMinutes),
    status: 'Available',
    phone: '+91 98000 ',
  });

  const filteredDoctors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.doctors.filter((d) => {
      const matchesStatus =
        statusFilter === 'All' || d.status === statusFilter;
      const matchesQuery =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.specialization.toLowerCase().includes(q) ||
        d.code.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [state.doctors, searchQuery, statusFilter]);

  const openCreateModal = () => {
    setEditingDoctor(null);
    setFormState({
      branchId: defaultBranchId,
      name: '',
      qualification: 'MBBS, MD',
      specialization: 'General Physician',
      consultationFeeInr: '650',
      roomNumber: 'OPD 105',
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      opdStartTime: '09:30',
      opdEndTime: '17:00',
      slotDurationMinutes: String(state.appointmentSettings.slotDurationMinutes),
      status: 'Available',
      phone: '+91 98000 10199',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (doctor: Doctor) => {
    setEditingDoctor(doctor);
    setFormState({
      branchId: doctor.branchId || defaultBranchId,
      name: doctor.name,
      qualification: doctor.qualification,
      specialization: doctor.specialization,
      consultationFeeInr: String(doctor.consultationFeeInr),
      roomNumber: doctor.roomNumber,
      workingDays: doctor.workingDays,
      opdStartTime: doctor.opdStartTime,
      opdEndTime: doctor.opdEndTime,
      slotDurationMinutes: String(doctor.slotDurationMinutes),
      status: doctor.status,
      phone: doctor.phone,
    });
    setIsModalOpen(true);
  };

  const toggleDay = (day: DayOfWeek) => {
    setFormState((prev) => ({
      ...prev,
      workingDays: prev.workingDays.includes(day)
        ? prev.workingDays.filter((d) => d !== day)
        : [...prev.workingDays, day],
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) return;

    const payload = {
      branchId: formState.branchId || defaultBranchId,
      name: formState.name.trim(),
      qualification: formState.qualification.trim(),
      specialization: formState.specialization.trim(),
      consultationFeeInr: Math.max(0, Number(formState.consultationFeeInr) || 500),
      roomNumber: formState.roomNumber.trim() || 'OPD 101',
      workingDays:
        formState.workingDays.length > 0
          ? formState.workingDays
          : (['Monday'] as DayOfWeek[]),
      opdStartTime: formState.opdStartTime,
      opdEndTime: formState.opdEndTime,
      slotDurationMinutes: Math.max(
        5,
        Number(formState.slotDurationMinutes) || 15
      ),
      status: formState.status,
      phone: formState.phone.trim(),
    };

    if (editingDoctor) {
      updateDoctor({ ...editingDoctor, ...payload });
    } else {
      addDoctor(payload);
    }
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Doctor Roster & OPD Schedules
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Configure branch assignments, consultant fees, OPD rooms, and availability ·{' '}
            <span className="tabular-nums">{state.doctors.length} consultants</span>
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          Add Doctor
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by doctor name, specialization, or code"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto">
          {['All', 'Available', 'In OPD', 'On Leave'].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === status
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Doctors Table */}
      {filteredDoctors.length === 0 ? (
        <EmptyState
          icon={Stethoscope}
          title={
            state.doctors.length === 0
              ? 'No doctors configured yet'
              : 'No doctors match the current filter'
          }
          description={
            state.doctors.length === 0
              ? 'Add your clinic’s doctors, consultation fees, and OPD schedules to enable appointment booking.'
              : 'Adjust your search or add a new consultant profile to the selected branch roster.'
          }
          actionLabel="Add Doctor"
          onAction={openCreateModal}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-medium">Doctor</th>
                  <th className="px-4 py-3 font-medium">Specialization</th>
                  <th className="px-4 py-3 font-medium">Branch, Room & Hours</th>
                  <th className="px-4 py-3 font-medium">Working Days</th>
                  <th className="px-4 py-3 font-medium text-right">Fee</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDoctors.map((doc) => {
                  const branch = branchMap.get(doc.branchId);
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/75">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900">{doc.name}</p>
                        <p className="text-slate-500">
                          <span className="font-mono">{doc.code}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{doc.qualification}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">
                        {doc.specialization}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <p className="font-medium text-slate-800">
                          {branch?.name ?? 'Primary Branch'} · {doc.roomNumber}
                        </p>
                        <p className="font-mono tabular-nums text-slate-500">
                          {doc.opdStartTime} – {doc.opdEndTime} ({doc.slotDurationMinutes}m)
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 max-w-[200px]">
                        {doc.workingDays.map((d) => d.slice(0, 3)).join(', ')}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatInr(doc.consultationFeeInr)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <StatusText status={doc.status} />
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-3">
                        <select
                          aria-label={`Change status for ${doc.name}`}
                          value={doc.status}
                          onChange={(e) =>
                            updateDoctorStatus(
                              doc.id,
                              e.target.value as DoctorStatus
                            )
                          }
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
                        >
                          <option value="Available">Available</option>
                          <option value="In OPD">In OPD</option>
                          <option value="On Leave">On Leave</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => openEditModal(doc)}
                          className="font-medium text-teal-700 hover:text-teal-900"
                        >
                          Configure
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Configure Doctor Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingDoctor ? `Configure ${editingDoctor.name}` : 'Add Consultant Doctor'}
        subtitle="Changes immediately update available doctors, branch schedules, and fees."
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Assigned Branch *
              </label>
              <select
                value={formState.branchId}
                onChange={(e) =>
                  setFormState({ ...formState, branchId: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {state.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.locality})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Doctor Name *
              </label>
              <input
                type="text"
                required
                value={formState.name}
                onChange={(e) =>
                  setFormState({ ...formState, name: e.target.value })
                }
                placeholder="Dr. Full Name"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Specialization *
              </label>
              <input
                type="text"
                required
                value={formState.specialization}
                onChange={(e) =>
                  setFormState({ ...formState, specialization: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Qualification
              </label>
              <input
                type="text"
                value={formState.qualification}
                onChange={(e) =>
                  setFormState({ ...formState, qualification: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Consultation Fee (INR) *
              </label>
              <input
                type="number"
                min={0}
                required
                value={formState.consultationFeeInr}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    consultationFeeInr: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                OPD Room
              </label>
              <input
                type="text"
                value={formState.roomNumber}
                onChange={(e) =>
                  setFormState({ ...formState, roomNumber: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                OPD Start Time
              </label>
              <input
                type="time"
                value={formState.opdStartTime}
                onChange={(e) =>
                  setFormState({ ...formState, opdStartTime: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                OPD End Time
              </label>
              <input
                type="time"
                value={formState.opdEndTime}
                onChange={(e) =>
                  setFormState({ ...formState, opdEndTime: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Slot Duration (mins)
              </label>
              <select
                value={formState.slotDurationMinutes}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    slotDurationMinutes: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="10">10 mins</option>
                <option value="15">15 mins</option>
                <option value="20">20 mins</option>
                <option value="30">30 mins</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Current Status
              </label>
              <select
                value={formState.status}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    status: e.target.value as DoctorStatus,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="Available">Available</option>
                <option value="In OPD">In OPD</option>
                <option value="On Leave">On Leave</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-2">
                Working Days
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_DAYS.map((day) => {
                  const selected = formState.workingDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleDay(day)}
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-teal-700 bg-teal-50 text-teal-800'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {day.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
            >
              {editingDoctor ? 'Save Doctor Config' : 'Add Doctor'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
