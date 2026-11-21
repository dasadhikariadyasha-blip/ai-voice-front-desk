import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  PlugZap,
  Search,
  Users,
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { Modal } from '../../components/common/Modal';
import { StatusText } from '../../components/common/StatusText';
import { useClinic } from '../../context/ClinicContext';
import { Gender, Patient } from '../../types/clinic';

interface PatientsPageProps {
  onOpenMigration?: () => void;
  onOpenIntegrations?: () => void;
}

export function PatientsPage({
  onOpenMigration,
  onOpenIntegrations,
}: PatientsPageProps) {
  const {
    state,
    addPatient,
    updatePatient,
    executeConnectedPatientLookup,
    executeConnectedPatientRegistration,
    createHumanHandoverRequest,
  } = useClinic();
  const [searchQuery, setSearchQuery] = useState('');
  const [languageFilter, setLanguageFilter] = useState<string>('All');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  const [extLookupQuery, setExtLookupQuery] = useState('');
  const [extFeedback, setExtFeedback] = useState<{
    ok: boolean;
    message: string;
    idempotencyKey?: string;
    retryable?: boolean;
    requiresHandover?: boolean;
    actionContext?: string;
  } | null>(null);
  const [extRegName, setExtRegName] = useState('');
  const [extRegPhone, setExtRegPhone] = useState('');
  const [extRegLocality, setExtRegLocality] = useState('');
  const [extRegIdempotencyKey, setExtRegIdempotencyKey] = useState<string | null>(
    null
  );
  const [showExtRegForm, setShowExtRegForm] = useState(false);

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
    primaryBranchId: string;
    fullName: string;
    age: string;
    gender: Gender;
    phone: string;
    locality: string;
    city: string;
    bloodGroup: string;
    preferredLanguage: Patient['preferredLanguage'];
    emergencyContactName: string;
    emergencyContactPhone: string;
    notes: string;
  }>({
    primaryBranchId: defaultBranchId,
    fullName: '',
    age: '30',
    gender: 'Female',
    phone: '+91 ',
    locality: '',
    city: state.profile.city,
    bloodGroup: 'O+',
    preferredLanguage: 'English',
    emergencyContactName: '',
    emergencyContactPhone: '+91 ',
    notes: '',
  });

  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.patients.filter((p) => {
      const matchesLanguage =
        languageFilter === 'All' || p.preferredLanguage === languageFilter;
      const matchesQuery =
        !q ||
        p.fullName.toLowerCase().includes(q) ||
        p.uhid.toLowerCase().includes(q) ||
        (p.externalMrn ?? '').toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        p.locality.toLowerCase().includes(q) ||
        (p.existingDiagnoses ?? '').toLowerCase().includes(q);
      return matchesLanguage && matchesQuery;
    });
  }, [state.patients, searchQuery, languageFilter]);

  const openCreateModal = () => {
    setEditingPatient(null);
    setFormState({
      primaryBranchId: defaultBranchId,
      fullName: '',
      age: '32',
      gender: 'Female',
      phone: '+91 ',
      locality: '',
      city: state.profile.city,
      bloodGroup: 'O+',
      preferredLanguage: 'English',
      emergencyContactName: '',
      emergencyContactPhone: '+91 ',
      notes: '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (patient: Patient) => {
    setEditingPatient(patient);
    setFormState({
      primaryBranchId: patient.primaryBranchId || defaultBranchId,
      fullName: patient.fullName,
      age: String(patient.age),
      gender: patient.gender,
      phone: patient.phone,
      locality: patient.locality,
      city: patient.city,
      bloodGroup: patient.bloodGroup,
      preferredLanguage: patient.preferredLanguage,
      emergencyContactName: patient.emergencyContactName,
      emergencyContactPhone: patient.emergencyContactPhone,
      notes: patient.notes,
    });
    setIsModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.fullName.trim() || !formState.phone.trim()) return;

    const selectedBranch = branchMap.get(formState.primaryBranchId);

    const payload = {
      primaryBranchId: formState.primaryBranchId || defaultBranchId,
      fullName: formState.fullName.trim(),
      age: Math.max(0, Number(formState.age) || 0),
      gender: formState.gender,
      phone: formState.phone.trim(),
      locality:
        formState.locality.trim() ||
        selectedBranch?.locality ||
        state.profile.city,
      city: formState.city.trim() || selectedBranch?.city || state.profile.city,
      bloodGroup: formState.bloodGroup,
      preferredLanguage: formState.preferredLanguage,
      emergencyContactName:
        formState.emergencyContactName.trim() || 'Family Contact',
      emergencyContactPhone:
        formState.emergencyContactPhone.trim() || formState.phone.trim(),
      notes: formState.notes.trim(),
    };

    if (editingPatient) {
      updatePatient({ ...editingPatient, ...payload });
      if (selectedPatient?.id === editingPatient.id) {
        setSelectedPatient({ ...editingPatient, ...payload });
      }
    } else {
      addPatient(payload);
    }
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Patient Directory
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {state.clinic.isDemo
              ? `Demo patient records scoped to ${state.clinic.name}`
              : `Clinic patient records isolated to ${state.clinic.name}`}{' '}
            · <span className="tabular-nums">{state.patients.length} registered</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {onOpenIntegrations && state.clinic.operatingMode === 'connected' && (
            <button
              type="button"
              onClick={onOpenIntegrations}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <PlugZap className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Integration Console</span>
            </button>
          )}
          {onOpenMigration && (
            <button
              type="button"
              onClick={onOpenMigration}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Migrate Patient Data</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
          >
            Register Patient
          </button>
        </div>
      </div>

      {/* Connected Mode External Patient Source-of-Truth Section */}
      {state.clinic.operatingMode === 'connected' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  External Patient Lookup & Identifier Mapping
                </h3>
                <StatusText
                  status={state.integrationConfig?.syncStatus ?? 'Not Configured'}
                />
              </div>
              <p className="mt-0.5 text-slate-500">
                Connected Mode keeps{' '}
                <span className="font-medium text-slate-700">
                  {state.integrationConfig?.softwareName || 'your existing software'}
                </span>{' '}
                as source of truth. Lookups query external identifiers without creating conflicting standalone patient duplicates.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setExtRegIdempotencyKey(`patreg-${Date.now()}`);
                setShowExtRegForm((v) => !v);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto"
            >
              {showExtRegForm ? 'Hide External Registration' : 'Register in External Software'}
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = executeConnectedPatientLookup(extLookupQuery);
              if (res.ok) {
                setExtFeedback({
                  ok: true,
                  message: `External lookup matched ${res.data?.length ?? 0} patient identifier(s) via ${state.integrationConfig?.softwareName || 'external software'} (Ref ${res.externalReferenceId}).`,
                });
              } else {
                setExtFeedback({
                  ok: false,
                  message:
                    res.errorMessage ||
                    'External patient lookup failed. Do not duplicate records locally.',
                  idempotencyKey: res.idempotencyKey,
                  retryable: res.retryable,
                  requiresHandover: res.requiresHandover,
                  actionContext: `Patient lookup query "${extLookupQuery || 'all'}"`,
                });
              }
            }}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={extLookupQuery}
              onChange={(e) => setExtLookupQuery(e.target.value)}
              placeholder="Search external patient by name, phone, or external MRN (leave empty to fetch recent sample)"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 whitespace-nowrap"
            >
              Lookup External Patient
            </button>
          </form>

          {showExtRegForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!extRegName.trim() || !extRegPhone.trim()) return;
                const key = extRegIdempotencyKey ?? `patreg-${Date.now()}`;
                setExtRegIdempotencyKey(key);
                const res = executeConnectedPatientRegistration({
                  branchId: defaultBranchId,
                  fullName: extRegName.trim(),
                  phone: extRegPhone.trim(),
                  locality: extRegLocality.trim() || state.profile.city,
                  idempotencyKey: key,
                });
                if (res.ok) {
                  setExtFeedback({
                    ok: true,
                    message: `Registered in external software (${res.externalReferenceId}) and stored identifier mapping cleanly.`,
                  });
                  setExtRegName('');
                  setExtRegPhone('');
                  setExtRegLocality('');
                  setExtRegIdempotencyKey(`patreg-${Date.now()}`);
                  setShowExtRegForm(false);
                } else {
                  setExtFeedback({
                    ok: false,
                    message:
                      res.errorMessage ||
                      'External patient registration could not complete.',
                    idempotencyKey: res.idempotencyKey,
                    retryable: res.retryable,
                    requiresHandover: res.requiresHandover,
                    actionContext: `Register patient ${extRegName} (${extRegPhone})`,
                  });
                }
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 p-4 grid grid-cols-1 gap-3 sm:grid-cols-4 items-end"
            >
              <div>
                <label className="block font-medium text-slate-700">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={extRegName}
                  onChange={(e) => setExtRegName(e.target.value)}
                  placeholder="Patient full name"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Phone *
                </label>
                <input
                  type="text"
                  required
                  value={extRegPhone}
                  onChange={(e) => setExtRegPhone(e.target.value)}
                  placeholder="+91 98000 00000"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Locality
                </label>
                <input
                  type="text"
                  value={extRegLocality}
                  onChange={(e) => setExtRegLocality(e.target.value)}
                  placeholder={state.profile.city}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
              >
                Confirm External Registration
              </button>
            </form>
          )}

          {extFeedback && (
            <div
              className={`flex flex-col gap-2 rounded-lg border px-4 py-3 ${
                extFeedback.ok
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <div className="flex items-start gap-2">
                {extFeedback.ok ? (
                  <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-red-700" aria-hidden="true" />
                )}
                <span className="flex-1">{extFeedback.message}</span>
              </div>
              {!extFeedback.ok && extFeedback.requiresHandover && (
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  <button
                    type="button"
                    onClick={() => {
                      createHumanHandoverRequest({
                        branchId: defaultBranchId,
                        sourceFlow: 'patient_lookup',
                        patientName: extRegName || extLookupQuery || 'Unresolved Patient',
                        patientPhone: extRegPhone || state.profile.phone,
                        requestedDetails:
                          extFeedback.actionContext || 'External patient sync',
                        failureReason: extFeedback.message,
                        recommendedAction: 'Staff Handover',
                        idempotencyKey:
                          extFeedback.idempotencyKey || `pat-hnd-${Date.now()}`,
                      });
                      setExtFeedback({
                        ok: true,
                        message:
                          'Logged callback / staff handover request in Integrations → Staff Handover Queue. No duplicate standalone record was created.',
                      });
                    }}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1 font-medium text-slate-800 hover:bg-slate-50"
                  >
                    Log Callback / Staff Handover
                  </button>
                </div>
              )}
            </div>
          )}

          {state.externalPatientMappings.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-2 font-medium">External ID / MRN</th>
                    <th className="px-4 py-2 font-medium">Patient Name</th>
                    <th className="px-4 py-2 font-medium">Phone</th>
                    <th className="px-4 py-2 font-medium">Source Software</th>
                    <th className="px-4 py-2 font-medium">Last Synced</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.externalPatientMappings.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {m.externalPatientId} · {m.externalMrn}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {m.fullName}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">
                        {m.phone}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {m.sourceSoftwareName}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                        {new Date(m.lastSyncedAt).toLocaleString('en-IN', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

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
            placeholder="Search by name, UHID, phone, or locality"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto">
          <span className="text-xs text-slate-500 whitespace-nowrap">Language:</span>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {['All', 'English', 'Hindi', 'Kannada', 'Tamil', 'Marathi'].map(
              (lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguageFilter(lang)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    languageFilter === lang
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang}
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Table or Empty State */}
      {filteredPatients.length === 0 ? (
        <EmptyState
          icon={Users}
          title={
            state.patients.length === 0
              ? 'No patients registered yet'
              : 'No matching patients'
          }
          description={
            state.patients.length === 0
              ? 'Register your clinic’s first patient record to start scheduling appointments and diagnostic bookings.'
              : 'Try clearing your search filter or register a new patient record.'
          }
          actionLabel="Register Patient"
          onAction={openCreateModal}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-medium">UHID</th>
                  <th className="px-4 py-3 font-medium">Patient Name</th>
                  <th className="px-4 py-3 font-medium">Age / Gender</th>
                  <th className="px-4 py-3 font-medium">Phone</th>
                  <th className="px-4 py-3 font-medium">Branch & Locality</th>
                  <th className="px-4 py-3 font-medium">Language</th>
                  <th className="px-5 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPatients.map((patient) => {
                  const branch = branchMap.get(patient.primaryBranchId);
                  return (
                    <tr key={patient.id} className="hover:bg-slate-50/75">
                      <td className="px-5 py-3 font-mono tabular-nums font-medium text-slate-700 whitespace-nowrap">
                        <p>{patient.uhid}</p>
                        {patient.externalMrn && (
                          <p className="text-slate-400 font-normal">
                            MRN {patient.externalMrn}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setSelectedPatient(patient)}
                          className="font-medium text-slate-900 hover:text-teal-700 text-left"
                        >
                          {patient.fullName}
                        </button>
                        <p className="text-slate-400">
                          {patient.existingDiagnoses
                            ? `Dx: ${patient.existingDiagnoses}`
                            : `Blood Group: ${patient.bloodGroup || 'Not recorded'}`}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-700 tabular-nums whitespace-nowrap">
                        {patient.age > 0
                          ? `${patient.age} yrs`
                          : patient.dateOfBirth
                            ? `DOB ${patient.dateOfBirth}`
                            : 'Age N/A'}{' '}
                        · {patient.gender}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {patient.phone}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <p className="font-medium text-slate-800">
                          {branch?.name ?? 'Primary Branch'}
                        </p>
                        <p className="text-slate-500">
                          {[patient.locality, patient.city]
                            .filter(Boolean)
                            .join(', ') || 'Location not recorded'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {patient.preferredLanguage}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => setSelectedPatient(patient)}
                          className="font-medium text-slate-600 hover:text-slate-900"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(patient)}
                          className="font-medium text-teal-700 hover:text-teal-900"
                        >
                          Edit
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

      {/* Patient Detail Modal */}
      <Modal
        isOpen={Boolean(selectedPatient)}
        onClose={() => setSelectedPatient(null)}
        title={selectedPatient?.fullName ?? 'Patient Record'}
        subtitle={
          selectedPatient
            ? `UHID ${selectedPatient.uhid} · Registered ${selectedPatient.registeredAt}`
            : undefined
        }
      >
        {selectedPatient && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div>
                <p className="text-slate-500">Demographics</p>
                <p className="mt-1 font-medium text-slate-900">
                  {selectedPatient.age > 0
                    ? `${selectedPatient.age} years`
                    : 'Age not recorded'}{' '}
                  · {selectedPatient.gender} · Blood Group{' '}
                  {selectedPatient.bloodGroup || 'Not recorded'}
                </p>
                {selectedPatient.dateOfBirth && (
                  <p className="mt-0.5 font-mono text-slate-500">
                    DOB: {selectedPatient.dateOfBirth}
                  </p>
                )}
              </div>
              <div>
                <p className="text-slate-500">Contact & External ID</p>
                <p className="mt-1 font-mono tabular-nums font-medium text-slate-900">
                  {selectedPatient.phone}
                </p>
                {selectedPatient.externalMrn && (
                  <p className="mt-0.5 font-mono text-slate-500">
                    External MRN: {selectedPatient.externalMrn}
                  </p>
                )}
              </div>
              <div>
                <p className="text-slate-500">Primary Branch</p>
                <p className="mt-1 font-medium text-slate-900">
                  {branchMap.get(selectedPatient.primaryBranchId)?.name ??
                    'Primary Branch'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Preferred Language</p>
                <p className="mt-1 font-medium text-slate-900">
                  {selectedPatient.preferredLanguage}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-slate-500">Address / Locality</p>
                <p className="mt-1 font-medium text-slate-900">
                  {selectedPatient.address ||
                    [selectedPatient.locality, selectedPatient.city]
                      .filter(Boolean)
                      .join(', ') ||
                    'Not recorded'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-slate-500">Emergency Contact</p>
                <p className="mt-1 font-medium text-slate-900">
                  {selectedPatient.emergencyContactName ? (
                    <>
                      {selectedPatient.emergencyContactName}{' '}
                      {selectedPatient.emergencyContactPhone && (
                        <span className="font-mono tabular-nums text-slate-600">
                          ({selectedPatient.emergencyContactPhone})
                        </span>
                      )}
                    </>
                  ) : (
                    'Not recorded'
                  )}
                </p>
              </div>
            </div>

            {(selectedPatient.medicalHistory ||
              selectedPatient.existingDiagnoses ||
              selectedPatient.currentMedications ||
              selectedPatient.allergies ||
              selectedPatient.previousAppointmentsSummary ||
              selectedPatient.importBatchId ||
              selectedPatient.importSourceMethod) && (
              <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
                <p className="font-semibold text-slate-900">
                  Migrated Source & Clinical Summary
                </p>
                {selectedPatient.existingDiagnoses && (
                  <div>
                    <p className="text-slate-500">Existing Diagnoses</p>
                    <p className="text-slate-900">
                      {selectedPatient.existingDiagnoses}
                    </p>
                  </div>
                )}
                {selectedPatient.medicalHistory && (
                  <div>
                    <p className="text-slate-500">Medical History</p>
                    <p className="text-slate-900">
                      {selectedPatient.medicalHistory}
                    </p>
                  </div>
                )}
                {selectedPatient.currentMedications && (
                  <div>
                    <p className="text-slate-500">Current Medications</p>
                    <p className="text-slate-900">
                      {selectedPatient.currentMedications}
                    </p>
                  </div>
                )}
                {selectedPatient.allergies && (
                  <div>
                    <p className="text-slate-500">Allergies</p>
                    <p className="text-red-700 font-medium">
                      {selectedPatient.allergies}
                    </p>
                  </div>
                )}
                {selectedPatient.previousAppointmentsSummary && (
                  <div>
                    <p className="text-slate-500">Previous Appointments</p>
                    <p className="text-slate-900">
                      {selectedPatient.previousAppointmentsSummary}
                    </p>
                  </div>
                )}
                {(selectedPatient.importBatchId ||
                  selectedPatient.importSourceMethod) && (
                  <div className="border-t border-slate-100 pt-2 font-mono text-slate-500 space-y-0.5">
                    {selectedPatient.importSourceMethod && (
                      <p>
                        Migration Method: {selectedPatient.importSourceMethod}
                        {selectedPatient.importSourceReference
                          ? ` · ${selectedPatient.importSourceReference}`
                          : ''}
                      </p>
                    )}
                    {selectedPatient.ocrConfidencePercent !== undefined && (
                      <p>
                        Document OCR Confidence:{' '}
                        {selectedPatient.ocrConfidencePercent}%
                      </p>
                    )}
                    {selectedPatient.importBatchId && (
                      <p>Import Batch: {selectedPatient.importBatchId}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div>
              <p className="font-medium text-slate-700">Reception / Historical Notes</p>
              <p className="mt-1 text-slate-600 leading-relaxed">
                {selectedPatient.notes || 'No reception notes recorded.'}
              </p>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  const target = selectedPatient;
                  setSelectedPatient(null);
                  openEditModal(target);
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Edit Patient
              </button>
              <button
                type="button"
                onClick={() => setSelectedPatient(null)}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Register / Edit Patient Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingPatient ? 'Edit Patient' : 'Register Patient'}
        subtitle={
          state.clinic.isDemo
            ? 'Demo patient record scoped to the Demo Environment.'
            : 'Patient record scoped to your clinic and selected branch.'
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Primary Branch *
              </label>
              <select
                value={formState.primaryBranchId}
                onChange={(e) => {
                  const b = branchMap.get(e.target.value);
                  setFormState({
                    ...formState,
                    primaryBranchId: e.target.value,
                    city: b?.city ?? formState.city,
                  });
                }}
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
                Full Name *
              </label>
              <input
                type="text"
                required
                value={formState.fullName}
                onChange={(e) =>
                  setFormState({ ...formState, fullName: e.target.value })
                }
                placeholder="e.g., Meera Deshpande"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">Age *</label>
              <input
                type="number"
                min={0}
                max={120}
                required
                value={formState.age}
                onChange={(e) =>
                  setFormState({ ...formState, age: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">Gender</label>
              <select
                value={formState.gender}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    gender: e.target.value as Gender,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Phone Number *
              </label>
              <input
                type="text"
                required
                value={formState.phone}
                onChange={(e) =>
                  setFormState({ ...formState, phone: e.target.value })
                }
                placeholder="+91 98000 00000"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Preferred Language
              </label>
              <select
                value={formState.preferredLanguage}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    preferredLanguage: e.target.value as Patient['preferredLanguage'],
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
                <option value="Kannada">Kannada</option>
                <option value="Tamil">Tamil</option>
                <option value="Marathi">Marathi</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Locality / Area
              </label>
              <input
                type="text"
                value={formState.locality}
                onChange={(e) =>
                  setFormState({ ...formState, locality: e.target.value })
                }
                placeholder="e.g., Main Road / Sector 4"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Blood Group
              </label>
              <select
                value={formState.bloodGroup}
                onChange={(e) =>
                  setFormState({ ...formState, bloodGroup: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Emergency Contact Name
              </label>
              <input
                type="text"
                value={formState.emergencyContactName}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    emergencyContactName: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Emergency Contact Phone
              </label>
              <input
                type="text"
                value={formState.emergencyContactPhone}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    emergencyContactPhone: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Reception Notes
              </label>
              <textarea
                rows={2}
                value={formState.notes}
                onChange={(e) =>
                  setFormState({ ...formState, notes: e.target.value })
                }
                placeholder="Optional front-desk remarks"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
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
              {editingPatient ? 'Save Changes' : 'Register Patient'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
