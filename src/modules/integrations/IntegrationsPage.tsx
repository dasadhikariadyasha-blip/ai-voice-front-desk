import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  KeyRound,
  PlugZap,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { StatusText } from '../../components/common/StatusText';
import { useClinic } from '../../context/ClinicContext';
import {
  AUTH_SCHEME_OPTIONS,
  buildCapabilitiesMap,
  CONNECTION_METHOD_OPTIONS,
  createDefaultIntegrationConfig,
  GENERIC_CONNECTOR_TEMPLATES,
  INTEGRATION_CAPABILITY_METADATA,
  isCapabilityAuthorised,
} from '../../services/integrations/integrationEngine';
import {
  ClinicIntegrationConfig,
  IntegrationAuthScheme,
  IntegrationCapabilityKey,
  IntegrationConnectionMethod,
  IntegrationFieldMappingRule,
  IntegrationSimulatedHealth,
  OperatingMode,
} from '../../types/clinic';

type IntegrationTab =
  | 'overview_config'
  | 'capabilities'
  | 'auth_mapping'
  | 'logs'
  | 'handovers';

export function IntegrationsPage() {
  const {
    state,
    updateClinicOperatingMode,
    saveIntegrationConfig,
    runManualIntegrationTest,
    retryIntegrationOperation,
    resolveHumanHandoverRequest,
  } = useClinic();

  const [activeTab, setActiveTab] = useState<IntegrationTab>('overview_config');
  const [bannerFeedback, setBannerFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [draftConfig, setDraftConfig] = useState<ClinicIntegrationConfig>(() =>
    state.integrationConfig
      ? state.integrationConfig
      : createDefaultIntegrationConfig(state.clinic.id)
  );

  const [newMapping, setNewMapping] = useState<{
    entity: IntegrationFieldMappingRule['entity'];
    internalField: string;
    externalField: string;
    direction: IntegrationFieldMappingRule['direction'];
    required: boolean;
  }>({
    entity: 'patient',
    internalField: '',
    externalField: '',
    direction: 'bidirectional',
    required: false,
  });

  useEffect(() => {
    setDraftConfig(
      state.integrationConfig ?? createDefaultIntegrationConfig(state.clinic.id)
    );
  }, [state.clinic.id, state.integrationConfig]);

  const isConnectedMode = state.clinic.operatingMode === 'connected';
  const pendingHandovers = useMemo(
    () =>
      state.integrationHandovers.filter(
        (h) => h.status === 'Pending Staff Action'
      ),
    [state.integrationHandovers]
  );

  const supportedCount = useMemo(
    () =>
      Object.values(draftConfig.declaredCapabilities).filter((c) => c.supported)
        .length,
    [draftConfig.declaredCapabilities]
  );

  const persistDraft = (next: ClinicIntegrationConfig, note?: string) => {
    setDraftConfig(next);
    saveIntegrationConfig(next);
    if (note) {
      setBannerFeedback({ ok: true, message: note });
    }
  };

  const handleModeChange = (mode: OperatingMode) => {
    updateClinicOperatingMode(mode);
    setBannerFeedback({
      ok: true,
      message:
        mode === 'connected'
          ? 'Operating mode switched to Connected Mode (existing clinic software acts as source of truth).'
          : 'Operating mode switched to Standalone Mode (platform records manage clinic operations).',
    });
  };

  const handleApplyTemplate = (templateId: string) => {
    const tpl = GENERIC_CONNECTOR_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const supportedSet = new Set(tpl.supportedByDefault);
    const next: ClinicIntegrationConfig = {
      ...draftConfig,
      connectorTemplateId: tpl.id,
      providerCategory: tpl.providerCategory,
      connectionMethod: tpl.defaultMethod,
      authPlaceholder: {
        ...draftConfig.authPlaceholder,
        authScheme: tpl.defaultAuthScheme,
        headerName:
          AUTH_SCHEME_OPTIONS.find((a) => a.id === tpl.defaultAuthScheme)
            ?.headerDefault ?? 'Authorization',
      },
      declaredCapabilities: buildCapabilitiesMap(tpl.supportedByDefault),
      writePermissions: {
        registerPatients: supportedSet.has('patientRegistration'),
        updatePatientRecords: supportedSet.has('patientRecordUpdates'),
        createAppointments: supportedSet.has('appointmentCreation'),
        rescheduleAppointments: supportedSet.has('appointmentRescheduling'),
        cancelAppointments: supportedSet.has('appointmentCancellation'),
        createDiagnosticBookings: supportedSet.has('diagnosticBooking'),
        scheduleHomeCollection: supportedSet.has('homeCollectionScheduling'),
      },
    };
    persistDraft(next, `Applied generic template: ${tpl.title}`);
  };

  const handleToggleCapabilitySupport = (key: IntegrationCapabilityKey) => {
    const currentlySupported =
      draftConfig.declaredCapabilities[key]?.supported ?? false;
    const next: ClinicIntegrationConfig = {
      ...draftConfig,
      declaredCapabilities: {
        ...draftConfig.declaredCapabilities,
        [key]: {
          ...draftConfig.declaredCapabilities[key],
          supported: !currentlySupported,
        },
      },
    };
    persistDraft(next);
  };

  const handleTogglePermissionForCapability = (
    key: IntegrationCapabilityKey
  ) => {
    const read = { ...draftConfig.readPermissions };
    const write = { ...draftConfig.writePermissions };
    switch (key) {
      case 'patientLookup':
        read.patientRecords = !read.patientRecords;
        break;
      case 'patientRegistration':
        write.registerPatients = !write.registerPatients;
        break;
      case 'patientRecordUpdates':
        write.updatePatientRecords = !write.updatePatientRecords;
        break;
      case 'doctorDirectory':
        read.doctorDirectory = !read.doctorDirectory;
        break;
      case 'doctorAvailability':
        read.doctorAvailability = !read.doctorAvailability;
        break;
      case 'appointmentCreation':
        write.createAppointments = !write.createAppointments;
        break;
      case 'appointmentRescheduling':
        write.rescheduleAppointments = !write.rescheduleAppointments;
        break;
      case 'appointmentCancellation':
        write.cancelAppointments = !write.cancelAppointments;
        break;
      case 'diagnosticTestCatalogue':
        read.diagnosticCatalogue = !read.diagnosticCatalogue;
        break;
      case 'diagnosticBooking':
        write.createDiagnosticBookings = !write.createDiagnosticBookings;
        break;
      case 'homeCollectionScheduling':
        write.scheduleHomeCollection = !write.scheduleHomeCollection;
        break;
    }
    persistDraft({
      ...draftConfig,
      readPermissions: read,
      writePermissions: write,
    });
  };

  const getPermissionValueForCapability = (
    key: IntegrationCapabilityKey
  ): boolean => {
    switch (key) {
      case 'patientLookup':
        return draftConfig.readPermissions.patientRecords;
      case 'patientRegistration':
        return draftConfig.writePermissions.registerPatients;
      case 'patientRecordUpdates':
        return draftConfig.writePermissions.updatePatientRecords;
      case 'doctorDirectory':
        return draftConfig.readPermissions.doctorDirectory;
      case 'doctorAvailability':
        return draftConfig.readPermissions.doctorAvailability;
      case 'appointmentCreation':
        return draftConfig.writePermissions.createAppointments;
      case 'appointmentRescheduling':
        return draftConfig.writePermissions.rescheduleAppointments;
      case 'appointmentCancellation':
        return draftConfig.writePermissions.cancelAppointments;
      case 'diagnosticTestCatalogue':
        return draftConfig.readPermissions.diagnosticCatalogue;
      case 'diagnosticBooking':
        return draftConfig.writePermissions.createDiagnosticBookings;
      case 'homeCollectionScheduling':
        return draftConfig.writePermissions.scheduleHomeCollection;
    }
  };

  const handleSaveGeneral = (e: React.FormEvent) => {
    e.preventDefault();
    persistDraft(
      draftConfig,
      'Integration connector configuration saved (metadata only; zero credentials stored in browser).'
    );
  };

  const handleTestConnection = () => {
    saveIntegrationConfig(draftConfig);
    const res = runManualIntegrationTest();
    setBannerFeedback({
      ok: res.ok,
      message: res.ok
        ? `Simulated test succeeded for ${res.data?.softwareName} (${res.data?.latencyMsSimulated}ms simulated, ${res.data?.supportedCount} capabilities declared).`
        : res.errorMessage || 'Simulated connection test failed.',
    });
  };

  const handleRetryLog = (logId: string) => {
    const res = retryIntegrationOperation(logId);
    setBannerFeedback({
      ok: res.ok,
      message: res.ok
        ? res.outcome === 'Duplicate_Prevented'
          ? `Idempotency check prevented duplicate write — original reference ${res.externalReferenceId} confirmed.`
          : `Retry succeeded safely (${res.externalReferenceId}).`
        : res.errorMessage || 'Safe retry failed while external software remains unavailable.',
    });
  };

  const handleAddFieldMapping = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMapping.internalField.trim() || !newMapping.externalField.trim()) {
      return;
    }
    const next: ClinicIntegrationConfig = {
      ...draftConfig,
      fieldMappings: [
        ...draftConfig.fieldMappings,
        {
          id: `map-${Date.now()}`,
          entity: newMapping.entity,
          internalField: newMapping.internalField.trim(),
          externalField: newMapping.externalField.trim(),
          direction: newMapping.direction,
          required: newMapping.required,
        },
      ],
    };
    persistDraft(next, 'Field mapping rule added.');
    setNewMapping({
      entity: 'patient',
      internalField: '',
      externalField: '',
      direction: 'bidirectional',
      required: false,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Software Integrations & Operating Mode
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Configure whether {state.clinic.name} connects to existing clinic software or runs standalone on this platform. Scoped strictly to this clinic.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={!isConnectedMode}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Test Connection (Demo Simulation)</span>
          </button>
        </div>
      </div>

      {/* Honest Prototype Disclosure Banner */}
      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-xs">
        <ShieldCheck
          className="h-4 w-4 mt-0.5 shrink-0 text-teal-700"
          aria-hidden="true"
        />
        <div className="space-y-1 text-slate-600 leading-relaxed">
          <p className="font-semibold text-slate-900">
            Prototype Simulation & Credential Security Boundary
          </p>
          <p>
            This module uses a vendor-agnostic connector contract (<span className="font-mono text-slate-800">ClinicIntegrationConnector</span>) paired with a clearly labelled simulated demo adapter. Real live external clinic software APIs are not connected in this browser-only prototype. No API keys, OAuth client secrets, or passwords are stored in frontend state or <span className="font-mono text-slate-800">localStorage</span> — only backend KMS/Vault secret reference placeholders are recorded.
          </p>
        </div>
      </div>

      {bannerFeedback && (
        <div
          role={bannerFeedback.ok ? 'status' : 'alert'}
          className={`flex items-start gap-2.5 rounded-xl border px-5 py-3.5 text-xs ${
            bannerFeedback.ok
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {bannerFeedback.ok ? (
            <CheckCircle2
              className="h-4 w-4 mt-0.5 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className="h-4 w-4 mt-0.5 shrink-0 text-red-700"
              aria-hidden="true"
            />
          )}
          <span className="flex-1">{bannerFeedback.message}</span>
          <button
            type="button"
            onClick={() => setBannerFeedback(null)}
            className="font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Operating Mode Switcher */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Clinic Operating Mode
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Choose whether existing software remains the system of record or our platform manages operations natively.
            </p>
          </div>
          <StatusText
            status={isConnectedMode ? 'Connected Mode' : 'Standalone Mode'}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
          <button
            type="button"
            onClick={() => handleModeChange('connected')}
            className={`text-left rounded-lg border p-4 transition-colors ${
              isConnectedMode
                ? 'border-teal-700 bg-teal-50/50'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-900">
                Mode A: Connected Mode — Keep Existing Software
              </span>
              {isConnectedMode && (
                <Check className="h-4 w-4 text-teal-700 shrink-0" />
              )}
            </div>
            <p className="mt-1.5 text-slate-600 leading-relaxed">
              Continue using your existing clinic management software. Our AI platform automates patient calls, appointments, enquiries and clinic operations alongside it.
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleModeChange('standalone')}
            className={`text-left rounded-lg border p-4 transition-colors ${
              !isConnectedMode
                ? 'border-teal-700 bg-teal-50/50'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-900">
                Mode B: Standalone Mode — Use Our Clinic Platform
              </span>
              {!isConnectedMode && (
                <Check className="h-4 w-4 text-teal-700 shrink-0" />
              )}
            </div>
            <p className="mt-1.5 text-slate-600 leading-relaxed">
              Manage your patients, doctors, appointments, diagnostics and clinic operations through our platform, with AI automation built in.
            </p>
          </button>
        </div>
      </section>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">
            Integration Status
          </p>
          <div className="mt-2">
            <StatusText
              status={
                !isConnectedMode
                  ? 'Disabled'
                  : state.integrationConfig?.syncStatus ?? draftConfig.syncStatus
              }
            />
          </div>
          <p className="mt-1 text-xs text-slate-500 truncate">
            {draftConfig.softwareName || 'External software not named'}
          </p>
        </div>

        <div className="p-4 sm:border-t lg:border-t-0 border-slate-200">
          <p className="text-xs font-medium text-slate-500">
            Declared Capabilities
          </p>
          <p className="mt-2 font-display text-xl font-semibold text-slate-900 tabular-nums">
            {supportedCount}
            <span className="text-xs font-normal text-slate-400">
              {' '}
              / {INTEGRATION_CAPABILITY_METADATA.length}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Explicitly checked per operation
          </p>
        </div>

        <div className="p-4 sm:border-t lg:border-t-0 border-slate-200">
          <p className="text-xs font-medium text-slate-500">
            Last Successful Sync
          </p>
          <p className="mt-2 font-mono text-xs font-semibold text-slate-900 tabular-nums">
            {state.integrationConfig?.lastSuccessfulSyncAt
              ? new Date(
                  state.integrationConfig.lastSuccessfulSyncAt
                ).toLocaleString('en-IN', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })
              : 'Not synced yet'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {state.externalPatientMappings.length} mapped external patients
          </p>
        </div>

        <div className="p-4 sm:border-t lg:border-t-0 border-slate-200">
          <p className="text-xs font-medium text-slate-500">
            Pending Handovers
          </p>
          <p className="mt-2 font-display text-xl font-semibold text-slate-900 tabular-nums">
            {pendingHandovers.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Callbacks / staff fallback tasks
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-full overflow-x-auto">
        {(
          [
            { id: 'overview_config', label: 'Connector Configuration' },
            { id: 'capabilities', label: 'Capabilities & Permissions (11)' },
            { id: 'auth_mapping', label: 'Auth & Field Mapping' },
            {
              id: 'logs',
              label: `Operation & Error Logs (${state.integrationLogs.length})`,
            },
            {
              id: 'handovers',
              label: `Staff Handover Queue (${pendingHandovers.length})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Provider & Connection Setup */}
      {activeTab === 'overview_config' && (
        <form
          onSubmit={handleSaveGeneral}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-6 text-xs"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Existing Software Connector Setup (Vendor-Agnostic)
              </h3>
              <p className="mt-0.5 text-slate-500">
                Select a generic protocol template and enter your clinic’s existing software name and connection endpoint.
              </p>
            </div>
            <span className="font-mono text-slate-500">
              Tenant ID: {state.clinic.id}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Generic Connector Profile Template
              </label>
              <select
                value={draftConfig.connectorTemplateId}
                onChange={(e) => handleApplyTemplate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {GENERIC_CONNECTOR_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Software Provider Category *
              </label>
              <input
                type="text"
                required
                value={draftConfig.providerCategory}
                onChange={(e) =>
                  setDraftConfig({
                    ...draftConfig,
                    providerCategory: e.target.value,
                  })
                }
                placeholder="e.g., OPD Practice Management / LIMS / Custom EHR"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Existing Software Name *
              </label>
              <input
                type="text"
                required
                value={draftConfig.softwareName}
                onChange={(e) =>
                  setDraftConfig({
                    ...draftConfig,
                    softwareName: e.target.value,
                  })
                }
                placeholder="Enter your clinic software name"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Connection Method
              </label>
              <select
                value={draftConfig.connectionMethod}
                onChange={(e) =>
                  setDraftConfig({
                    ...draftConfig,
                    connectionMethod: e.target
                      .value as IntegrationConnectionMethod,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {CONNECTION_METHOD_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Prototype Simulated Connector Health
              </label>
              <select
                value={draftConfig.simulatedHealth}
                onChange={(e) => {
                  const nextHealth = e.target
                    .value as IntegrationSimulatedHealth;
                  const updated = {
                    ...draftConfig,
                    simulatedHealth: nextHealth,
                  };
                  persistDraft(
                    updated,
                    `Simulated connector health set to "${nextHealth}". Run Test Connection or perform an operation to observe behaviour.`
                  );
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="healthy">
                  Healthy (Simulated 200/201 OK)
                </option>
                <option value="unreachable">
                  Simulate Unreachable / Timeout (503)
                </option>
                <option value="auth_failed">
                  Simulate Authorisation Error (401)
                </option>
                <option value="rate_limited">
                  Simulate Rate Limit Exceeded (429)
                </option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Connector Gateway Endpoint Placeholder
              </label>
              <input
                type="text"
                value={draftConfig.baseUrlPlaceholder}
                onChange={(e) =>
                  setDraftConfig({
                    ...draftConfig,
                    baseUrlPlaceholder: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          {state.integrationConfig?.lastErrorMessage && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-900">
              <span className="font-semibold">Latest Integration Error: </span>
              {state.integrationConfig.lastErrorMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <span className="text-slate-500 font-mono tabular-nums">
              {state.integrationConfig?.lastTestedAt
                ? `Last tested: ${new Date(state.integrationConfig.lastTestedAt).toLocaleString('en-IN')}`
                : 'Connection not tested yet'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={!isConnectedMode}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45"
              >
                Run Simulated Test
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
              >
                Save Connector Settings
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Tab 2: 11 Capabilities & Granular Permissions */}
      {activeTab === 'capabilities' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden text-xs">
          <div className="border-b border-slate-200 px-6 py-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Explicit Integration Capabilities & Read/Write Permissions
              </h3>
              <p className="mt-0.5 text-slate-500">
                Each capability is tracked individually. Operations marked unsupported or not permitted are strictly blocked and routed to staff handover.
              </p>
            </div>
            <span className="font-mono tabular-nums text-slate-600">
              {supportedCount} / 11 Supported
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-medium">Capability</th>
                  <th className="px-4 py-3 font-medium">Domain & Access</th>
                  <th className="px-4 py-3 font-medium">
                    Supported by Software
                  </th>
                  <th className="px-4 py-3 font-medium">
                    Authorised Permission
                  </th>
                  <th className="px-5 py-3 font-medium text-right">
                    Effective Enforcement
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {INTEGRATION_CAPABILITY_METADATA.map((cap) => {
                  const supported =
                    draftConfig.declaredCapabilities[cap.key]?.supported ??
                    false;
                  const permitted = getPermissionValueForCapability(cap.key);
                  const authCheck = isCapabilityAuthorised(
                    draftConfig,
                    cap.key
                  );

                  return (
                    <tr key={cap.key} className="hover:bg-slate-50/75">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {cap.label}
                        </p>
                        <p className="mt-0.5 text-slate-500 max-w-md">
                          {cap.description}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <p className="font-medium text-slate-800">
                          {cap.category}
                        </p>
                        <p className="font-mono text-slate-500 uppercase">
                          {cap.direction}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={supported}
                            onChange={() =>
                              handleToggleCapabilitySupport(cap.key)
                            }
                            className="h-4 w-4 rounded border-slate-300 text-teal-700"
                          />
                          <span className="text-slate-700">
                            {supported ? 'Supported' : 'Unsupported'}
                          </span>
                        </label>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={permitted}
                            onChange={() =>
                              handleTogglePermissionForCapability(cap.key)
                            }
                            className="h-4 w-4 rounded border-slate-300 text-teal-700"
                          />
                          <span className="text-slate-700">
                            {cap.direction === 'read'
                              ? 'Allow Read'
                              : 'Allow Write'}
                          </span>
                        </label>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <StatusText
                          status={
                            authCheck.allowed
                              ? 'Active'
                              : authCheck.code === 'unsupported'
                                ? 'Blocked_Unsupported'
                                : 'Blocked_Unauthorised'
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Auth Placeholder & Field Mapping */}
      {activeTab === 'auth_mapping' && (
        <div className="space-y-6 text-xs">
          <form
            onSubmit={handleSaveGeneral}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
          >
            <div className="flex items-start gap-3">
              <KeyRound
                className="h-4 w-4 mt-0.5 shrink-0 text-teal-700"
                aria-hidden="true"
              />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Authorised Access Placeholder (Zero Secrets Stored in Browser)
                </h3>
                <p className="mt-0.5 text-slate-500">
                  Stores only backend KMS / Secret Manager reference identifiers and OAuth scheme metadata. Raw tokens and client secrets are never entered or persisted in frontend storage.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">
                  Authentication Scheme
                </label>
                <select
                  value={draftConfig.authPlaceholder.authScheme}
                  onChange={(e) => {
                    const scheme = e.target.value as IntegrationAuthScheme;
                    setDraftConfig({
                      ...draftConfig,
                      authPlaceholder: {
                        ...draftConfig.authPlaceholder,
                        authScheme: scheme,
                        headerName:
                          AUTH_SCHEME_OPTIONS.find((o) => o.id === scheme)
                            ?.headerDefault ?? 'Authorization',
                      },
                    });
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  {AUTH_SCHEME_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Backend Vault Secret Reference Alias
                </label>
                <input
                  type="text"
                  value={draftConfig.authPlaceholder.vaultSecretReference}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      authPlaceholder: {
                        ...draftConfig.authPlaceholder,
                        vaultSecretReference: e.target.value,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  OAuth / Token Endpoint Placeholder
                </label>
                <input
                  type="text"
                  value={draftConfig.authPlaceholder.tokenEndpointPlaceholder}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      authPlaceholder: {
                        ...draftConfig.authPlaceholder,
                        tokenEndpointPlaceholder: e.target.value,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Authorisation Header Name
                </label>
                <input
                  type="text"
                  value={draftConfig.authPlaceholder.headerName}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      authPlaceholder: {
                        ...draftConfig.authPlaceholder,
                        headerName: e.target.value,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftConfig.authPlaceholder.credentialConfigured}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      authPlaceholder: {
                        ...draftConfig.authPlaceholder,
                        credentialConfigured: e.target.checked,
                      },
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span className="text-slate-700">
                  Backend secret reference marked provisioned (uncheck to simulate missing vault secret)
                </span>
              </label>

              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
              >
                Save Auth Metadata
              </button>
            </div>
          </form>

          {/* Field Mapping Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Schema Field Mapping (Internal ↔ External Software)
              </h3>
              <p className="mt-0.5 text-slate-500">
                Maps internal patient, doctor, appointment, and diagnostic fields to external software payload keys.
              </p>
            </div>

            <form
              onSubmit={handleAddFieldMapping}
              className="border-b border-slate-200 bg-slate-50 px-6 py-4 grid grid-cols-1 gap-3 sm:grid-cols-5 items-end"
            >
              <div>
                <label className="block font-medium text-slate-700">
                  Entity
                </label>
                <select
                  value={newMapping.entity}
                  onChange={(e) =>
                    setNewMapping({
                      ...newMapping,
                      entity: e.target
                        .value as IntegrationFieldMappingRule['entity'],
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                >
                  <option value="patient">patient</option>
                  <option value="doctor">doctor</option>
                  <option value="appointment">appointment</option>
                  <option value="diagnostic">diagnostic</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Internal Field *
                </label>
                <input
                  type="text"
                  required
                  value={newMapping.internalField}
                  onChange={(e) =>
                    setNewMapping({
                      ...newMapping,
                      internalField: e.target.value,
                    })
                  }
                  placeholder="e.g., dateOfBirth"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  External Field *
                </label>
                <input
                  type="text"
                  required
                  value={newMapping.externalField}
                  onChange={(e) =>
                    setNewMapping({
                      ...newMapping,
                      externalField: e.target.value,
                    })
                  }
                  placeholder="e.g., patient_dob"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Direction
                </label>
                <select
                  value={newMapping.direction}
                  onChange={(e) =>
                    setNewMapping({
                      ...newMapping,
                      direction: e.target
                        .value as IntegrationFieldMappingRule['direction'],
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                >
                  <option value="bidirectional">bidirectional</option>
                  <option value="read">read</option>
                  <option value="write">write</option>
                </select>
              </div>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
              >
                Add Mapping
              </button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-2.5 font-medium">Entity</th>
                    <th className="px-4 py-2.5 font-medium">Internal Field</th>
                    <th className="px-4 py-2.5 font-medium">External Field</th>
                    <th className="px-4 py-2.5 font-medium">Direction</th>
                    <th className="px-5 py-2.5 font-medium text-right">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftConfig.fieldMappings.map((rule) => (
                    <tr key={rule.id}>
                      <td className="px-5 py-2.5 font-medium text-slate-900 uppercase">
                        {rule.entity}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">
                        {rule.internalField}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-teal-800">
                        {rule.externalField}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {rule.direction}
                        {rule.required ? ' · Required' : ''}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            persistDraft({
                              ...draftConfig,
                              fieldMappings: draftConfig.fieldMappings.filter(
                                (r) => r.id !== rule.id
                              ),
                            })
                          }
                          className="font-medium text-red-700 hover:text-red-900"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Integration Logs & Idempotent Retry */}
      {activeTab === 'logs' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden text-xs">
          <div className="border-b border-slate-200 px-6 py-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Integration Operations & Failure Log
              </h3>
              <p className="mt-0.5 text-slate-500">
                Every read/write request logs an idempotency key. Retryable failures replay with the exact same key to prevent duplicate bookings.
              </p>
            </div>
          </div>

          {state.integrationLogs.length === 0 ? (
            <div className="px-6 py-10 text-center text-slate-500">
              No integration operations logged yet for {state.clinic.name}. Run &ldquo;Test Connection&rdquo; or execute a Connected Mode lookup or booking.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-3 font-medium">Time & Operation</th>
                    <th className="px-4 py-3 font-medium">Summary</th>
                    <th className="px-4 py-3 font-medium">Idempotency Key</th>
                    <th className="px-4 py-3 font-medium">Outcome</th>
                    <th className="px-5 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.integrationLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/75 align-top">
                      <td className="px-5 py-3 whitespace-nowrap">
                        <p className="font-medium text-slate-900">
                          {log.operation}
                        </p>
                        <p className="font-mono tabular-nums text-slate-400">
                          {new Date(log.timestamp).toLocaleTimeString('en-GB', {
                            hour12: false,
                          })}{' '}
                          · {log.direction}
                          {log.httpStatusSimulated
                            ? ` · HTTP ${log.httpStatusSimulated}`
                            : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-slate-800">{log.requestSummary}</p>
                        {log.errorMessage && (
                          <p className="mt-0.5 text-red-700">
                            {log.errorMessage}
                          </p>
                        )}
                        {log.externalReferenceId && (
                          <p className="mt-0.5 font-mono text-teal-700">
                            Ref: {log.externalReferenceId}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-500 max-w-[180px] truncate">
                        {log.idempotencyKey}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusText status={log.outcome} />
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {log.retryable && log.retryPayload ? (
                          <button
                            type="button"
                            onClick={() => handleRetryLog(log.id)}
                            className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-900"
                          >
                            <PlugZap className="h-3.5 w-3.5" />
                            <span>Retry Safely</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Human Handover & Callback Queue */}
      {activeTab === 'handovers' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden text-xs">
          <div className="border-b border-slate-200 px-6 py-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Human Handover & Callback Queue
            </h3>
            <p className="mt-0.5 text-slate-500">
              Requests logged when external clinic software is unavailable or lacks a required capability, ensuring patients are never given false confirmations.
            </p>
          </div>

          {state.integrationHandovers.length === 0 ? (
            <div className="px-6 py-10 text-center text-slate-500">
              No callback or staff handover tasks logged for {state.clinic.name}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-3 font-medium">Patient</th>
                    <th className="px-4 py-3 font-medium">Requested Action</th>
                    <th className="px-4 py-3 font-medium">Failure Reason</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.integrationHandovers.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/75 align-top">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">
                          {item.patientName}
                        </p>
                        <p className="font-mono tabular-nums text-slate-500">
                          {item.patientPhone}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">
                          {item.recommendedAction} ({item.sourceFlow})
                        </p>
                        <p className="text-slate-600">
                          {item.requestedDetails}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-red-700 max-w-xs">
                        {item.failureReason}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusText status={item.status} />
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {item.status === 'Pending Staff Action' ? (
                          <button
                            type="button"
                            onClick={() => resolveHumanHandoverRequest(item.id)}
                            className="font-medium text-teal-700 hover:text-teal-900"
                          >
                            Mark Resolved
                          </button>
                        ) : (
                          <span className="text-slate-400 font-mono tabular-nums">
                            {item.resolvedAt
                              ? new Date(item.resolvedAt).toLocaleDateString(
                                  'en-IN'
                                )
                              : 'Resolved'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
