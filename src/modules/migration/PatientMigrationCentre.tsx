import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Database,
  History,
  RotateCcw,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { Modal } from '../../components/common/Modal';
import { useClinic } from '../../context/ClinicContext';
import { MIGRATION_CONNECTORS } from '../../services/migration/connectors';
import { ImportMethod, NavSection, PatientImportBatch } from '../../types/clinic';
import { PatientMigrationWorkflow } from './PatientMigrationWorkflow';

type CentreTab = 'wizard' | 'history' | 'connectors';

interface PatientMigrationCentreProps {
  returnTo: NavSection;
  onNavigate: (section: NavSection) => void;
}

const IMPORT_METHOD_LABELS: Record<ImportMethod, string> = {
  spreadsheet_xlsx: 'Spreadsheet (.xlsx)',
  spreadsheet_csv: 'Spreadsheet (.csv)',
  document_ocr: 'Scans & Document OCR',
  software_connector: 'Clinic Software Export',
  manual_batch: 'Manual Reception Batch',
};

export function PatientMigrationCentre({
  returnTo,
  onNavigate,
}: PatientMigrationCentreProps) {
  const { state, platform, rollbackPatientImportBatch } = useClinic();
  const [activeTab, setActiveTab] = useState<CentreTab>('wizard');
  const [rollbackTarget, setRollbackTarget] =
    useState<PatientImportBatch | null>(null);
  const [rollbackNotice, setRollbackNotice] = useState<string | null>(null);

  const defaultBranchId =
    state.activeBranch?.id ??
    state.branches.find((b) => b.isPrimary)?.id ??
    state.branches[0]?.id ??
    '';

  const branchMap = useMemo(
    () => new Map(state.branches.map((b) => [b.id, b])),
    [state.branches]
  );

  // Full clinic-wide patient list (not branch-filtered) ensures duplicate checks match across branches of the same clinic while never leaking other clinics.
  const clinicPatientsAllBranches = useMemo(
    () => platform.patients.filter((p) => p.clinicId === state.clinic.id),
    [platform.patients, state.clinic.id]
  );

  const defaultAdminName =
    state.users.find((u) => u.role === 'Clinic Admin')?.fullName ??
    state.users[0]?.fullName ??
    'Clinic Administrator';

  const handleConfirmRollback = () => {
    if (!rollbackTarget) return;
    const outcome = rollbackPatientImportBatch(
      rollbackTarget.id,
      defaultAdminName
    );
    setRollbackTarget(null);
    if (outcome.batch) {
      setRollbackNotice(
        `Rolled back batch ${outcome.batch.id} (${outcome.batch.sourceReference || outcome.batch.fileName}): removed ${outcome.removedPatientsCount} imported patient records and restored ${outcome.restoredPatientsCount} updated records. Manual and other-batch patient records were preserved.`
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onNavigate(returnTo === 'settings' ? 'settings' : 'patients')
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {returnTo === 'settings'
                  ? 'Back to Clinic Settings'
                  : 'Back to Patients'}
              </span>
            </button>
          </div>
          <h2 className="mt-3 font-display text-xl font-semibold text-slate-900">
            Patient Data Migration Centre
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Migrate existing patient records for{' '}
            <span className="font-medium text-slate-800">{state.clinic.name}</span>{' '}
            via spreadsheets, scanned documents, clinic software exports, or reception entry—unified behind duplicate review, admin approval, audit logs, and safe rollback.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('patients')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto"
        >
          <Users className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          <span className="tabular-nums">
            Patient Directory ({state.patients.length})
          </span>
        </button>
      </div>

      {/* Prototype & Privacy Disclosure */}
      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-xs">
        <ShieldCheck
          className="h-4 w-4 text-teal-700 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="space-y-1 text-slate-600">
          <p className="font-semibold text-slate-900">
            Local-Only Browser Processing & Honest Prototype Boundaries
          </p>
          <p className="leading-relaxed">
            Spreadsheets (.xlsx / .csv), PDFs/scanned image OCR, software export files, and manual entry batches run locally inside your browser—missing or unreadable clinical data is never invented. Live third-party clinic software APIs, SQL/backup dumps, cloud document storage, and remote ABDM exchanges are not connected in this prototype. All committed batches and requests are scoped strictly to{' '}
            <span className="font-mono text-slate-800">{state.clinic.code}</span>.
          </p>
        </div>
      </div>

      {rollbackNotice && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <p>{rollbackNotice}</p>
          <button
            type="button"
            onClick={() => setRollbackNotice(null)}
            className="font-medium text-emerald-800 hover:text-emerald-950 whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-full sm:w-fit overflow-x-auto text-xs">
        <button
          type="button"
          onClick={() => setActiveTab('wizard')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 font-medium whitespace-nowrap ${
            activeTab === 'wizard'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Migration Options</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 font-medium whitespace-nowrap tabular-nums ${
            activeTab === 'history'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            Audit Trail & Requests ({state.importBatches.length + state.softwareMigrationRequests.length})
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('connectors')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 font-medium whitespace-nowrap ${
            activeTab === 'connectors'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Database className="h-3.5 w-3.5" aria-hidden="true" />
          <span>External Connectors (Architecture)</span>
        </button>
      </div>

      {/* Tab 1: Unified 4-Option Migration Workflow */}
      {activeTab === 'wizard' && (
        <PatientMigrationWorkflow
          mode="standalone"
          clinicIdForPreview={state.clinic.id}
          clinicName={state.clinic.name}
          branches={state.branches.map((b) => ({
            id: b.id,
            name: b.name,
            locality: b.locality,
          }))}
          defaultBranchId={defaultBranchId}
          defaultAdministratorName={defaultAdminName}
          defaultContactEmail={state.profile.email}
          defaultContactPhone={state.profile.phone}
          existingPatients={clinicPatientsAllBranches}
          onViewPatients={() => onNavigate('patients')}
        />
      )}

      {/* Tab 2: Import Audit Trail, Rollback & Assisted Migration Requests */}
      {activeTab === 'history' && (
        <div className="space-y-6 text-xs">
          {state.importBatches.length === 0 ? (
            <EmptyState
              icon={History}
              title="No patient import batches yet"
              description={`Use any of the four migration options for ${state.clinic.name} to create an administrator-approved audit batch with safe rollback support.`}
              actionLabel="Start Patient Migration"
              onAction={() => setActiveTab('wizard')}
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 flex items-center justify-between">
                <h3 className="font-semibold text-slate-900">
                  Patient Import Audit Log ({state.importBatches.length})
                </h3>
                <span className="text-slate-500">
                  Scoped to {state.clinic.name}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="px-5 py-3 font-medium">
                        Batch & Import Method
                      </th>
                      <th className="px-4 py-3 font-medium">
                        Source Reference
                      </th>
                      <th className="px-4 py-3 font-medium">
                        Branch & Initiating Admin
                      </th>
                      <th className="px-4 py-3 font-medium">Timestamp</th>
                      <th className="px-4 py-3 font-medium">
                        Accepted / Rejected Counts
                      </th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium text-right">
                        Rollback
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.importBatches.map((batch) => {
                      const branchName =
                        branchMap.get(batch.branchId)?.name ?? 'Clinic Branch';
                      const accepted =
                        batch.acceptedCount ??
                        batch.createdCount + batch.updatedCount;
                      const rejected = batch.rejectedCount ?? batch.skippedCount;
                      return (
                        <tr
                          key={batch.id}
                          className="hover:bg-slate-50/75 align-top"
                        >
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-slate-900">
                              {batch.importMethod
                                ? IMPORT_METHOD_LABELS[batch.importMethod]
                                : batch.fileFormat.toUpperCase()}
                            </p>
                            <p className="mt-0.5 font-mono text-slate-500">
                              {batch.id}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-slate-700 max-w-xs">
                            <p className="font-medium text-slate-900 truncate">
                              {batch.sourceReference || batch.fileName}
                            </p>
                            <p className="mt-0.5 font-mono text-slate-500 truncate">
                              {batch.fileName}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            <p className="font-medium text-slate-900">
                              {branchName}
                            </p>
                            <p className="mt-0.5 text-slate-500">
                              {batch.importedBy}
                              {batch.approvedByAdmin ? ' (Approved)' : ''}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {batch.importedAt.slice(0, 19).replace('T', ' ')}
                          </td>
                          <td className="px-4 py-3.5 font-mono tabular-nums text-slate-700">
                            <p>
                              <span className="text-emerald-700 font-semibold">
                                {accepted} accepted
                              </span>{' '}
                              <span className="text-slate-500">
                                (+{batch.createdCount} new / ~{batch.updatedCount} updated)
                              </span>
                            </p>
                            <p className="mt-0.5 text-slate-500">
                              {rejected} rejected/skipped · {batch.totalDetected}{' '}
                              total
                            </p>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span
                              className={
                                batch.status === 'Completed'
                                  ? 'font-semibold text-emerald-700'
                                  : 'font-semibold text-slate-500'
                              }
                            >
                              {batch.status}
                            </span>
                            {batch.rolledBackAt && (
                              <p className="mt-0.5 font-mono text-slate-400">
                                {batch.rolledBackAt.slice(0, 10)}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            {batch.status === 'Completed' ? (
                              <button
                                type="button"
                                onClick={() => setRollbackTarget(batch)}
                                className="inline-flex items-center gap-1 font-medium text-red-700 hover:text-red-900"
                              >
                                <RotateCcw
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Roll Back Batch</span>
                              </button>
                            ) : (
                              <span className="text-slate-400">Rolled Back</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Assisted Software Migration Requests Log */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 flex items-center justify-between">
              <h3 className="font-semibold text-slate-900">
                Assisted Clinic Software Migration Requests (
                {state.softwareMigrationRequests.length})
              </h3>
              <span className="text-slate-500">
                Logged when no self-service connector exists
              </span>
            </div>

            {state.softwareMigrationRequests.length === 0 ? (
              <div className="px-5 py-6 text-slate-500">
                No assisted migration requests submitted for {state.clinic.name}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                      <th className="px-5 py-2.5 font-medium">
                        Request ID & Software
                      </th>
                      <th className="px-4 py-2.5 font-medium">Branch & Admin</th>
                      <th className="px-4 py-2.5 font-medium">Contact & Volume</th>
                      <th className="px-4 py-2.5 font-medium">Notes</th>
                      <th className="px-5 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.softwareMigrationRequests.map((req) => (
                      <tr key={req.id} className="align-top">
                        <td className="px-5 py-3">
                          <p className="font-semibold text-slate-900">
                            {req.softwareName}
                          </p>
                          <p className="mt-0.5 font-mono text-slate-500">
                            {req.id} · {req.requestedAt.slice(0, 16).replace('T', ' ')}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          <p className="font-medium text-slate-900">
                            {branchMap.get(req.branchId)?.name ?? 'Clinic Branch'}
                          </p>
                          <p className="mt-0.5 text-slate-500">
                            By {req.requestedBy}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                          <p>{req.contactPhone || 'Phone N/A'}</p>
                          <p className="font-sans text-slate-500">
                            {req.contactEmail || 'Email N/A'}
                            {req.estimatedPatientCount
                              ? ` · ~${req.estimatedPatientCount} records`
                              : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-600 max-w-xs">
                          {req.notes || 'No coordinator notes provided'}
                        </td>
                        <td className="px-5 py-3 font-semibold text-amber-700 whitespace-nowrap">
                          {req.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: External Integration Architecture */}
      {activeTab === 'connectors' && (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Modular Migration Connector Architecture
            </h3>
            <p className="mt-1 text-slate-600 leading-relaxed">
              The migration pipeline separates source extraction adapters from column mapping, OCR verification, validation, duplicate detection, and tenant-scoped commit/rollback. Only browser-local channels (spreadsheets, local OCR scans, software CSV/XLSX exports, and manual entry) are active in this prototype; live external APIs and server connectors remain cleanly stubbed.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {MIGRATION_CONNECTORS.map((connector) => (
              <div
                key={connector.id}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-slate-500 font-medium">
                      {connector.category}
                    </p>
                    <h4 className="mt-0.5 text-sm font-semibold text-slate-900">
                      {connector.name}
                    </h4>
                  </div>
                  <span
                    className={`font-semibold whitespace-nowrap ${
                      connector.availability === 'available_now'
                        ? 'text-emerald-700'
                        : 'text-slate-500'
                    }`}
                  >
                    {connector.availability === 'available_now'
                      ? 'Active Now'
                      : 'Not Live · Schema Ready'}
                  </span>
                </div>

                <p className="text-slate-600 leading-relaxed">
                  {connector.description}
                </p>

                <div className="border-t border-slate-100 pt-3 space-y-1.5">
                  <p className="text-slate-700">
                    <span className="font-medium text-slate-900">
                      Entities:
                    </span>{' '}
                    {connector.supportedEntities.join(' · ')}
                  </p>
                  <p className="text-slate-700">
                    <span className="font-medium text-slate-900">
                      Tenant Isolation:
                    </span>{' '}
                    {connector.dataIsolationContract}
                  </p>
                  <p className="text-slate-500">{connector.implementationNote}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Rollback Confirmation Modal */}
      <Modal
        isOpen={Boolean(rollbackTarget)}
        onClose={() => setRollbackTarget(null)}
        title="Confirm Safe Batch Rollback"
        subtitle={
          rollbackTarget
            ? `Batch ${rollbackTarget.id} · ${rollbackTarget.fileName}`
            : undefined
        }
      >
        {rollbackTarget && (
          <div className="space-y-4 text-xs">
            <p className="text-slate-700 leading-relaxed">
              Rolling back this import batch will remove only the{' '}
              <span className="font-semibold font-mono tabular-nums text-slate-900">
                {rollbackTarget.createdCount}
              </span>{' '}
              patient records created by{' '}
              <span className="font-medium text-slate-900">
                {rollbackTarget.fileName}
              </span>{' '}
              and restore{' '}
              <span className="font-semibold font-mono tabular-nums text-slate-900">
                {rollbackTarget.updatedCount}
              </span>{' '}
              explicitly overwritten records to their pre-import state.
            </p>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-600">
              Manually registered patients, appointments, diagnostic bookings, and records from other import batches or clinics will not be modified.
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setRollbackTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRollback}
                className="rounded-lg bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800"
              >
                Roll Back Import Batch
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
