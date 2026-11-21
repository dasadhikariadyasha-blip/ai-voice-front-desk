import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Gender } from '../../types/clinic';

export interface ManualPatientQueueEntry {
  tempId: string;
  externalMrn: string;
  fullName: string;
  phone: string;
  dateOfBirth: string;
  age: string;
  gender: Gender | '';
  address: string;
  existingDiagnoses: string;
  allergies: string;
  currentMedications: string;
  medicalHistory: string;
  notes: string;
}

interface ManualPatientBatchEntryProps {
  mode: 'standalone' | 'onboarding';
  clinicName: string;
  branchName: string;
  initialEntries?: ManualPatientQueueEntry[];
  onBack: () => void;
  onSubmitBatch: (
    rows: Record<string, string>[],
    entries: ManualPatientQueueEntry[]
  ) => void;
  onContinueWithoutRecords?: () => void;
}

const EMPTY_DRAFT: Omit<ManualPatientQueueEntry, 'tempId'> = {
  externalMrn: '',
  fullName: '',
  phone: '',
  dateOfBirth: '',
  age: '',
  gender: '',
  address: '',
  existingDiagnoses: '',
  allergies: '',
  currentMedications: '',
  medicalHistory: '',
  notes: '',
};

export function manualEntriesToCanonicalRows(
  entries: ManualPatientQueueEntry[]
): Record<string, string>[] {
  return entries.map((item) => ({
    'Patient ID / MRN': item.externalMrn.trim(),
    'Full Name': item.fullName.trim(),
    'Phone Number': item.phone.trim(),
    'Date of Birth': item.dateOfBirth.trim(),
    Age: item.age.trim(),
    Gender: item.gender.trim(),
    Address: item.address.trim(),
    'Existing Diagnoses': item.existingDiagnoses.trim(),
    Allergies: item.allergies.trim(),
    'Current Medications': item.currentMedications.trim(),
    'Medical History': item.medicalHistory.trim(),
    'Historical Notes': item.notes.trim(),
  }));
}

export function ManualPatientBatchEntry({
  mode,
  clinicName,
  branchName,
  initialEntries = [],
  onBack,
  onSubmitBatch,
  onContinueWithoutRecords,
}: ManualPatientBatchEntryProps) {
  const [entries, setEntries] =
    useState<ManualPatientQueueEntry[]>(initialEntries);
  const [draft, setDraft] =
    useState<Omit<ManualPatientQueueEntry, 'tempId'>>(EMPTY_DRAFT);
  const [formError, setFormError] = useState<string | null>(null);

  const handleAddPatient = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!draft.fullName.trim() || !draft.phone.trim()) {
      setFormError('Full Name and Phone Number are required to queue a record.');
      return;
    }

    setEntries((prev) => [
      ...prev,
      {
        ...draft,
        tempId: `man-${Date.now()}-${prev.length + 1}`,
      },
    ]);
    setDraft(EMPTY_DRAFT);
  };

  const handleRemoveEntry = (tempId: string) => {
    setEntries((prev) => prev.filter((item) => item.tempId !== tempId));
  };

  const handleEditEntry = (entry: ManualPatientQueueEntry) => {
    setDraft({
      externalMrn: entry.externalMrn,
      fullName: entry.fullName,
      phone: entry.phone,
      dateOfBirth: entry.dateOfBirth,
      age: entry.age,
      gender: entry.gender,
      address: entry.address,
      existingDiagnoses: entry.existingDiagnoses,
      allergies: entry.allergies,
      currentMedications: entry.currentMedications,
      medicalHistory: entry.medicalHistory,
      notes: entry.notes,
    });
    setEntries((prev) => prev.filter((item) => item.tempId !== entry.tempId));
  };

  const handleProceedToReview = () => {
    setFormError(null);

    // If user typed a valid draft but forgot to click "+ Add to Batch", include it automatically so no entry is lost
    let finalEntries = [...entries];
    if (draft.fullName.trim() || draft.phone.trim()) {
      if (!draft.fullName.trim() || !draft.phone.trim()) {
        setFormError(
          'Finish entering both Full Name and Phone Number for your unsaved entry, or clear those fields before continuing.'
        );
        return;
      }
      finalEntries = [
        ...finalEntries,
        {
          ...draft,
          tempId: `man-${Date.now()}-${finalEntries.length + 1}`,
        },
      ];
      setDraft(EMPTY_DRAFT);
      setEntries(finalEntries);
    }

    if (finalEntries.length === 0) {
      setFormError(
        'Add at least one patient record to the batch before sending it to validation review.'
      );
      return;
    }

    onSubmitBatch(manualEntriesToCanonicalRows(finalEntries), finalEntries);
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-medium text-teal-700">
            Option D · Quick Reception Manual Registration
          </p>
          <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
            Add One or Multiple Patients for {clinicName} ({branchName})
          </h3>
          <p className="mt-1 text-slate-600 leading-relaxed">
            Queue reception records one by one or continue with zero historical patients. All queued entries still pass through duplicate detection and administrator review before saving.
          </p>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Migration Options</span>
        </button>
      </div>

      {formError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-red-800"
        >
          {formError}
        </div>
      )}

      {/* Quick Entry Form */}
      <form
        onSubmit={handleAddPatient}
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <UserPlus className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <h4 className="font-semibold text-slate-900">
            New Patient Queue Entry
          </h4>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block font-medium text-slate-700">
              Full Name *
            </label>
            <input
              type="text"
              value={draft.fullName}
              onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
              placeholder="e.g., Meera Deshpande"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700">
              Phone Number *
            </label>
            <input
              type="text"
              value={draft.phone}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
              placeholder="+91 98450 11223"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700">
              Existing Patient ID / MRN
            </label>
            <input
              type="text"
              value={draft.externalMrn}
              onChange={(e) =>
                setDraft({ ...draft, externalMrn: e.target.value })
              }
              placeholder="Optional legacy MRN"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700">
              Date of Birth
            </label>
            <input
              type="date"
              value={draft.dateOfBirth}
              onChange={(e) =>
                setDraft({ ...draft, dateOfBirth: e.target.value })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700">Age (yrs)</label>
            <input
              type="number"
              min={0}
              max={120}
              value={draft.age}
              onChange={(e) => setDraft({ ...draft, age: e.target.value })}
              placeholder="Optional"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700">Gender</label>
            <select
              value={draft.gender}
              onChange={(e) =>
                setDraft({ ...draft, gender: e.target.value as Gender | '' })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              <option value="">Not specified</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700">
              Address / Locality
            </label>
            <input
              type="text"
              value={draft.address}
              onChange={(e) => setDraft({ ...draft, address: e.target.value })}
              placeholder="House/Street, Locality, City"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700">
              Known Allergies
            </label>
            <input
              type="text"
              value={draft.allergies}
              onChange={(e) =>
                setDraft({ ...draft, allergies: e.target.value })
              }
              placeholder="Optional (leave blank if unknown)"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700">
              Existing Diagnoses
            </label>
            <input
              type="text"
              value={draft.existingDiagnoses}
              onChange={(e) =>
                setDraft({ ...draft, existingDiagnoses: e.target.value })
              }
              placeholder="Optional"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700">
              Current Medications
            </label>
            <input
              type="text"
              value={draft.currentMedications}
              onChange={(e) =>
                setDraft({ ...draft, currentMedications: e.target.value })
              }
              placeholder="Optional"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700">
              Reception Notes
            </label>
            <input
              type="text"
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              placeholder="Optional notes"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Patient to Batch Queue</span>
          </button>
        </div>
      </form>

      {/* Queued Batch Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="font-semibold text-slate-900 tabular-nums">
            Queued Batch Records ({entries.length})
          </p>
          <span className="text-slate-500">
            Blank clinical fields stay unrecorded
          </span>
        </div>

        {entries.length === 0 ? (
          <div className="px-5 py-8 text-center text-slate-500">
            No patients queued yet. Add patients above to build a manual batch, or continue with zero records.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">#</th>
                  <th className="px-4 py-2.5 font-medium">Patient & MRN</th>
                  <th className="px-4 py-2.5 font-medium">Phone</th>
                  <th className="px-4 py-2.5 font-medium">Demographics</th>
                  <th className="px-4 py-2.5 font-medium">Clinical Notes</th>
                  <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((entry, idx) => (
                  <tr key={entry.tempId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                      #{idx + 1}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-900">
                        {entry.fullName}
                      </p>
                      {entry.externalMrn && (
                        <p className="font-mono text-slate-500">
                          MRN {entry.externalMrn}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-800">
                      {entry.phone}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 tabular-nums">
                      {[
                        entry.age ? `${entry.age} yrs` : null,
                        entry.gender || null,
                        entry.dateOfBirth ? `DOB ${entry.dateOfBirth}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Not specified'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {[
                        entry.existingDiagnoses
                          ? `Dx: ${entry.existingDiagnoses}`
                          : null,
                        entry.allergies ? `Allergies: ${entry.allergies}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'None entered'}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-3">
                      <button
                        type="button"
                        onClick={() => handleEditEntry(entry)}
                        className="font-medium text-teal-700 hover:text-teal-900"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveEntry(entry.tempId)}
                        className="inline-flex items-center gap-1 font-medium text-red-700 hover:text-red-900"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {mode === 'onboarding' && onContinueWithoutRecords ? (
          <button
            type="button"
            onClick={onContinueWithoutRecords}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
          >
            Continue with 0 Historical Records
          </button>
        ) : (
          <div />
        )}

        <button
          type="button"
          onClick={handleProceedToReview}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-5 py-2 font-medium text-white hover:bg-teal-800"
        >
          <span>Validate & Review Manual Batch ({entries.length})</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
