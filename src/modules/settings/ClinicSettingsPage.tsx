import React, { useEffect, useState } from 'react';
import { Check, FileSpreadsheet, PlugZap, Plus, RotateCcw } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { StatusText } from '../../components/common/StatusText';
import { useClinic } from '../../context/ClinicContext';
import {
  AllocationSettings,
  AppointmentSettings,
  ClinicBranch,
  ClinicCapabilities,
  ClinicProfile,
  ConversationConfig,
  DiagnosticTestCatalogItem,
  Patient,
  TenantUserRole,
  WorkingDayConfig,
} from '../../types/clinic';
import { formatInr } from '../../utils/formatters';

type SettingsTab =
  | 'profile'
  | 'branches'
  | 'hours'
  | 'rules'
  | 'allocation'
  | 'catalog'
  | 'users'
  | 'conversation';

const ALL_LANGUAGES: Patient['preferredLanguage'][] = [
  'English',
  'Hindi',
  'Kannada',
  'Tamil',
  'Marathi',
];

interface ClinicSettingsPageProps {
  onOpenMigration?: () => void;
  onOpenIntegrations?: () => void;
}

export function ClinicSettingsPage({
  onOpenMigration,
  onOpenIntegrations,
}: ClinicSettingsPageProps) {
  const {
    state,
    updateProfile,
    updateClinicCapabilities,
    updateWorkingHours,
    addBranch,
    updateBranch,
    updateAppointmentSettings,
    updateAllocationSettings,
    updateConversationConfig,
    addSimulatedLocality,
    removeSimulatedLocality,
    addDiagnosticCatalogItem,
    toggleDiagnosticCatalogActive,
    addTenantUser,
    toggleTenantUserStatus,
    resetDemoEnvironment,
  } = useClinic();

  const { capabilities } = state.clinic;

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const [profileForm, setProfileForm] = useState<ClinicProfile>(state.profile);
  const [selectedHoursBranchId, setSelectedHoursBranchId] = useState<string>(
    state.activeBranch?.id ??
      state.branches.find((b) => b.isPrimary)?.id ??
      state.branches[0]?.id ??
      ''
  );
  const [hoursForm, setHoursForm] = useState<WorkingDayConfig[]>(
    state.workingHours
  );
  const [rulesForm, setRulesForm] = useState<AppointmentSettings>(
    state.appointmentSettings
  );
  const [allocationForm, setAllocationForm] = useState<AllocationSettings>(
    state.allocationSettings
  );
  const [conversationForm, setConversationForm] = useState<ConversationConfig>(
    state.conversationConfig
  );

  const [newLocality, setNewLocality] = useState({
    name: '',
    xKm: '1.5',
    yKm: '1.0',
  });

  const [newTest, setNewTest] = useState<{
    code: string;
    name: string;
    category: DiagnosticTestCatalogItem['category'];
    priceInr: string;
    fastingRequired: boolean;
    turnaroundHours: string;
    branchIds: string[];
  }>({
    code: '',
    name: '',
    category: 'Pathology',
    priceInr: '500',
    fastingRequired: false,
    turnaroundHours: '12',
    branchIds: state.branches.map((b) => b.id),
  });

  const [newUser, setNewUser] = useState<{
    fullName: string;
    email: string;
    phone: string;
    role: TenantUserRole;
    branchIds: string[];
  }>({
    fullName: '',
    email: '',
    phone: '',
    role: 'Receptionist',
    branchIds: state.branches.map((b) => b.id),
  });

  // Add / Edit Branch Modal state
  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<ClinicBranch | null>(null);
  const [branchForm, setBranchForm] = useState<{
    code: string;
    name: string;
    address: string;
    locality: string;
    city: string;
    pincode: string;
    phone: string;
    offersDiagnosticServices: boolean;
    homeCollectionAvailable: boolean;
    isPrimary: boolean;
    isActive: boolean;
  }>({
    code: '',
    name: '',
    address: '',
    locality: '',
    city: state.clinic.city,
    pincode: state.clinic.pincode,
    phone: state.clinic.contactPhone,
    offersDiagnosticServices: capabilities.diagnosticTests,
    homeCollectionAvailable: capabilities.homeSampleCollection,
    isPrimary: false,
    isActive: true,
  });

  useEffect(() => {
    setProfileForm(state.profile);
    setRulesForm(state.appointmentSettings);
    setAllocationForm(state.allocationSettings);
    setConversationForm(state.conversationConfig);
    setNewTest((prev) => ({
      ...prev,
      branchIds: state.branches.map((b) => b.id),
    }));
    setNewUser((prev) => ({
      ...prev,
      branchIds: state.branches.map((b) => b.id),
    }));
  }, [
    state.clinic.id,
    state.profile,
    state.appointmentSettings,
    state.allocationSettings,
    state.conversationConfig,
    state.branches,
  ]);

  useEffect(() => {
    const defaultBranchId =
      state.activeBranch?.id ??
      state.branches.find((b) => b.isPrimary)?.id ??
      state.branches[0]?.id ??
      '';
    setSelectedHoursBranchId(defaultBranchId);
  }, [state.clinic.id, state.activeBranch?.id, state.branches]);

  useEffect(() => {
    const targetBranch = state.branches.find(
      (b) => b.id === selectedHoursBranchId
    );
    setHoursForm(targetBranch?.operatingHours ?? state.workingHours);
  }, [selectedHoursBranchId, state.branches, state.workingHours]);

  // Keep activeTab valid when diagnostic capabilities are turned off or clinic changes
  useEffect(() => {
    if (
      !capabilities.diagnosticTests &&
      (activeTab === 'allocation' || activeTab === 'catalog')
    ) {
      setActiveTab('profile');
    }
    if (
      activeTab === 'allocation' &&
      !(capabilities.diagnosticTests && capabilities.homeSampleCollection)
    ) {
      setActiveTab('profile');
    }
  }, [capabilities, activeTab]);

  const showSaved = (label: string) => {
    setSavedMessage(label);
    window.setTimeout(() => {
      setSavedMessage((current) => (current === label ? null : current));
    }, 3000);
  };

  const handleToggleCapability = (key: keyof ClinicCapabilities) => {
    const next: ClinicCapabilities = {
      ...capabilities,
      [key]: !capabilities[key],
    };
    if (key === 'diagnosticTests' && !next.diagnosticTests) {
      next.homeSampleCollection = false;
    }
    updateClinicCapabilities(next);
    showSaved('Clinic service capabilities updated');
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfile(profileForm);
    showSaved('Clinic profile updated across dashboard');
  };

  const handleSaveHours = (e: React.FormEvent) => {
    e.preventDefault();
    updateWorkingHours(hoursForm, selectedHoursBranchId || undefined);
    showSaved('Branch working hours saved');
  };

  const handleSaveRules = (e: React.FormEvent) => {
    e.preventDefault();
    updateAppointmentSettings(rulesForm);
    showSaved('Appointment & scheduling rules saved');
  };

  const handleSaveAllocation = (e: React.FormEvent) => {
    e.preventDefault();
    updateAllocationSettings(allocationForm);
    showSaved('Location-aware allocation rules saved');
  };

  const handleSaveConversation = (e: React.FormEvent) => {
    e.preventDefault();
    updateConversationConfig(conversationForm);
    showSaved('Tenant conversation configuration saved');
  };

  const handleAddLocality = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLocality.name.trim()) return;
    addSimulatedLocality({
      name: newLocality.name.trim(),
      xKm: Number(newLocality.xKm) || 0,
      yKm: Number(newLocality.yKm) || 0,
    });
    setNewLocality({ name: '', xKm: '1.5', yKm: '1.0' });
    showSaved('Simulated locality added');
  };

  const handleAddCatalogTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTest.name.trim() || !newTest.code.trim()) return;
    addDiagnosticCatalogItem({
      code: newTest.code.trim().toUpperCase(),
      name: newTest.name.trim(),
      category: newTest.category,
      priceInr: Math.max(0, Number(newTest.priceInr) || 0),
      fastingRequired: newTest.fastingRequired,
      turnaroundHours: Math.max(1, Number(newTest.turnaroundHours) || 6),
      branchIds:
        newTest.branchIds.length > 0
          ? newTest.branchIds
          : state.branches.map((b) => b.id),
      isActive: true,
    });
    setNewTest({
      code: '',
      name: '',
      category: 'Pathology',
      priceInr: '500',
      fastingRequired: false,
      turnaroundHours: '12',
      branchIds: state.branches.map((b) => b.id),
    });
    showSaved('Diagnostic test added to catalog');
  };

  const handleAddUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUser.fullName.trim() || !newUser.email.trim()) return;
    addTenantUser({
      fullName: newUser.fullName.trim(),
      email: newUser.email.trim(),
      phone: newUser.phone.trim() || state.profile.phone,
      role: newUser.role,
      branchIds:
        newUser.branchIds.length > 0
          ? newUser.branchIds
          : state.branches.map((b) => b.id),
    });
    setNewUser({
      fullName: '',
      email: '',
      phone: '',
      role: 'Receptionist',
      branchIds: state.branches.map((b) => b.id),
    });
    showSaved('Clinic team member added');
  };

  const openCreateBranchModal = () => {
    setEditingBranch(null);
    const nextIdx = String(state.branches.length + 1).padStart(2, '0');
    setBranchForm({
      code: `${state.clinic.code.slice(-3)}-${nextIdx}`,
      name: '',
      address: '',
      locality: '',
      city: state.clinic.city,
      pincode: state.clinic.pincode,
      phone: state.clinic.contactPhone,
      offersDiagnosticServices: capabilities.diagnosticTests,
      homeCollectionAvailable: capabilities.homeSampleCollection,
      isPrimary: false,
      isActive: true,
    });
    setIsBranchModalOpen(true);
  };

  const openEditBranchModal = (branch: ClinicBranch) => {
    setEditingBranch(branch);
    setBranchForm({
      code: branch.code,
      name: branch.name,
      address: branch.address,
      locality: branch.locality,
      city: branch.city,
      pincode: branch.pincode,
      phone: branch.phone,
      offersDiagnosticServices: branch.offersDiagnosticServices,
      homeCollectionAvailable: branch.homeCollectionAvailable,
      isPrimary: branch.isPrimary,
      isActive: branch.isActive,
    });
    setIsBranchModalOpen(true);
  };

  const handleSaveBranch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchForm.name.trim()) return;

    const offersDiag =
      capabilities.diagnosticTests && branchForm.offersDiagnosticServices;
    const allowsHome =
      offersDiag &&
      capabilities.homeSampleCollection &&
      branchForm.homeCollectionAvailable;

    if (editingBranch) {
      updateBranch({
        ...editingBranch,
        code: branchForm.code.trim() || editingBranch.code,
        name: branchForm.name.trim(),
        address: branchForm.address.trim() || editingBranch.address,
        locality: branchForm.locality.trim() || branchForm.city.trim(),
        city: branchForm.city.trim() || state.clinic.city,
        pincode: branchForm.pincode.trim() || state.clinic.pincode,
        phone: branchForm.phone.trim() || state.clinic.contactPhone,
        offersDiagnosticServices: offersDiag,
        homeCollectionAvailable: allowsHome,
        isActive: branchForm.isActive,
      });
      showSaved(`Branch "${branchForm.name.trim()}" updated`);
    } else {
      addBranch({
        code: branchForm.code.trim() || `BR-${state.branches.length + 1}`,
        name: branchForm.name.trim(),
        address: branchForm.address.trim() || state.clinic.address,
        locality: branchForm.locality.trim() || state.clinic.city,
        city: branchForm.city.trim() || state.clinic.city,
        pincode: branchForm.pincode.trim() || state.clinic.pincode,
        phone: branchForm.phone.trim() || state.clinic.contactPhone,
        operatingHours: state.workingHours.map((d) => ({ ...d })),
        offersDiagnosticServices: offersDiag,
        homeCollectionAvailable: allowsHome,
        isPrimary: false,
        isActive: branchForm.isActive,
      });
      showSaved(`Branch "${branchForm.name.trim()}" added`);
    }
    setIsBranchModalOpen(false);
  };

  const updateDayRow = (
    index: number,
    patch: Partial<WorkingDayConfig>
  ) => {
    setHoursForm((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  };

  const toggleLanguage = (lang: Patient['preferredLanguage']) => {
    setConversationForm((prev) => {
      const exists = prev.supportedLanguages.includes(lang);
      const next = exists
        ? prev.supportedLanguages.filter((l) => l !== lang)
        : [...prev.supportedLanguages, lang];
      return {
        ...prev,
        supportedLanguages: next.length > 0 ? next : ['English'],
      };
    });
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'profile', label: 'Clinic Details' },
    { id: 'branches', label: 'Branches' },
    { id: 'hours', label: 'Working Hours' },
    { id: 'rules', label: 'Appointment Rules' },
    ...(capabilities.diagnosticTests && capabilities.homeSampleCollection
      ? [{ id: 'allocation' as const, label: 'Allocation Rules' }]
      : []),
    ...(capabilities.diagnosticTests
      ? [{ id: 'catalog' as const, label: 'Diagnostic Catalog' }]
      : []),
    { id: 'users', label: 'Users & Access' },
    { id: 'conversation', label: 'AI Receptionist' },
  ];

  const branchMap = new Map(state.branches.map((b) => [b.id, b]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Clinic Settings
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Configure clinic capabilities, branches, operating hours, scheduling rules, staff access, and AI receptionist settings for{' '}
            <span className="font-medium text-slate-700">{state.clinic.name}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {savedMessage && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savedMessage}</span>
            </span>
          )}
          {onOpenIntegrations && (
            <button
              type="button"
              onClick={onOpenIntegrations}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <PlugZap className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Software Integrations</span>
            </button>
          )}
          {onOpenMigration && (
            <button
              type="button"
              onClick={onOpenMigration}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Patient Data Migration</span>
            </button>
          )}
          {state.clinic.isDemo && (
            <button
              type="button"
              onClick={() => {
                resetDemoEnvironment();
                showSaved('Demo Environment data restored');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Demo Data</span>
            </button>
          )}
        </div>
      </div>

      {/* Settings Navigation Tabs */}
      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-full overflow-x-auto">
        {tabs.map((tab) => (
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

      {/* Tab 1: Clinic Details & Capabilities */}
      {activeTab === 'profile' && (
        <div className="space-y-6 text-xs">
          {/* Clinic Type & Capability Toggles */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Clinic Configuration & Service Capabilities
                </h3>
                <p className="mt-0.5 text-slate-500">
                  Enable or disable clinical modules for this tenant. Navigation and operational screens adapt immediately.
                </p>
              </div>
              <span className="font-mono text-slate-700 font-medium">
                Mode: {state.clinic.clinicType}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 pt-1">
              <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={capabilities.doctorConsultations}
                  onChange={() => handleToggleCapability('doctorConsultations')}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <div>
                  <p className="font-semibold text-slate-900">
                    Doctor Consultations
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    OPD doctor roster, consultation fees, and appointment booking
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={capabilities.diagnosticTests}
                  onChange={() => handleToggleCapability('diagnosticTests')}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <div>
                  <p className="font-semibold text-slate-900">
                    Diagnostic Tests
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    Lab test catalogue, diagnostic bookings, and sample tracking
                  </p>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 rounded-lg border border-slate-200 p-4 ${
                  capabilities.diagnosticTests
                    ? 'bg-slate-50/70 cursor-pointer'
                    : 'bg-slate-100/70 opacity-60 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!capabilities.diagnosticTests}
                  checked={
                    capabilities.diagnosticTests &&
                    capabilities.homeSampleCollection
                  }
                  onChange={() => handleToggleCapability('homeSampleCollection')}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <div>
                  <p className="font-semibold text-slate-900">
                    Home Sample Collection
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    Phlebotomist dispatch, location-aware allocation, and field workflow
                  </p>
                </div>
              </label>
            </div>
          </section>

          <form
            onSubmit={handleSaveProfile}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Centre Identity & Contact Information
              </h3>
              <p className="mt-0.5 text-slate-500">
                Displayed in the navigation sidebar, top header, and booking confirmations.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">
                  Clinic / Diagnostic Centre Name *
                </label>
                <input
                  type="text"
                  required
                  value={profileForm.name}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, name: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Active Branch Label *
                </label>
                <input
                  type="text"
                  required
                  value={profileForm.branchLabel}
                  onChange={(e) =>
                    setProfileForm({
                      ...profileForm,
                      branchLabel: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Centre Code
                </label>
                <input
                  type="text"
                  value={profileForm.centreCode}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, centreCode: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Reception Phone
                </label>
                <input
                  type="text"
                  value={profileForm.phone}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, phone: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Administration Email
                </label>
                <input
                  type="email"
                  value={profileForm.email}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, email: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Prototype Registration ID
                </label>
                <input
                  type="text"
                  value={profileForm.registrationNumber}
                  onChange={(e) =>
                    setProfileForm({
                      ...profileForm,
                      registrationNumber: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700">
                  Street Address
                </label>
                <input
                  type="text"
                  value={profileForm.address}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, address: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">City</label>
                <input
                  type="text"
                  value={profileForm.city}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, city: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  PIN Code
                </label>
                <input
                  type="text"
                  value={profileForm.pincode}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, pincode: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-200 pt-4">
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 transition-colors"
              >
                Save Clinic Details
              </button>
            </div>
          </form>

          <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-sm font-semibold text-slate-900">
                  Operating Mode & External Software Integration
                </h3>
                <StatusText
                  status={
                    state.clinic.operatingMode === 'connected'
                      ? 'Connected Mode'
                      : 'Standalone Mode'
                  }
                />
              </div>
              <p className="text-slate-600 leading-relaxed">
                {state.clinic.operatingMode === 'connected'
                  ? `Connected software: ${state.integrationConfig?.softwareName || 'Unnamed external software'} (${state.integrationConfig?.syncStatus ?? 'Not Configured'}). Existing software stays the system of record.`
                  : 'Currently operating in Standalone Mode. Switch to Connected Mode or configure an external software connector anytime.'}
              </p>
            </div>
            {onOpenIntegrations && (
              <button
                type="button"
                onClick={onOpenIntegrations}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap self-start sm:self-auto"
              >
                <PlugZap className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                <span>Manage Integrations</span>
              </button>
            )}
          </section>

          {onOpenMigration && (
            <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  Patient Data Migration & Legacy Records Import
                </h3>
                <p className="text-slate-600 leading-relaxed">
                  Import Excel (.xlsx) or CSV (.csv) patient registers, review local column mappings and duplicate checks, inspect audit batches ({state.importBatches.length} recorded for {state.clinic.name}), or roll back a batch safely.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenMigration}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap self-start sm:self-auto"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Migration Centre</span>
              </button>
            </section>
          )}
        </div>
      )}

      {/* Tab 2: Branches Management */}
      {activeTab === 'branches' && (
        <div className="space-y-4 text-xs">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Clinic Branches ({state.branches.length})
              </h3>
              <p className="mt-0.5 text-slate-500">
                Each branch carries its own address, phone, operating hours, doctor roster, diagnostic availability, and home collection toggle.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateBranchModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 whitespace-nowrap self-start sm:self-auto"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Branch</span>
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-3 font-medium">Branch & Code</th>
                    <th className="px-4 py-3 font-medium">Address & Contact</th>
                    <th className="px-4 py-3 font-medium">Branch Services</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.branches.map((branch) => {
                    const monday = branch.operatingHours[0];
                    return (
                      <tr key={branch.id} className="hover:bg-slate-50/75 align-top">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">
                            {branch.name}
                            {branch.isPrimary && (
                              <span className="ml-1.5 text-teal-700 font-medium">
                                (Primary)
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 font-mono text-slate-500">
                            {branch.code}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-slate-600">
                          <p className="text-slate-800">{branch.address}</p>
                          <p className="mt-0.5 text-slate-500">
                            {branch.locality}, {branch.city} {branch.pincode} ·{' '}
                            <span className="font-mono">{branch.phone}</span>
                          </p>
                          {monday && (
                            <p className="mt-0.5 font-mono text-slate-400">
                              Mon: {monday.isOpen ? `${monday.openTime} – ${monday.closeTime}` : 'Closed'}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-slate-700">
                          <p>OPD Consultations</p>
                          <p className="text-slate-500">
                            {capabilities.diagnosticTests && branch.offersDiagnosticServices
                              ? branch.homeCollectionAvailable && capabilities.homeSampleCollection
                                ? 'Diagnostics + Home Collection'
                                : 'Walk-In Diagnostics'
                              : 'No Diagnostics at Branch'}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <StatusText status={branch.isActive ? 'Active' : 'Inactive'} />
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-3">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedHoursBranchId(branch.id);
                              setActiveTab('hours');
                            }}
                            className="font-medium text-slate-600 hover:text-slate-900"
                          >
                            Hours
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditBranchModal(branch)}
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
        </div>
      )}

      {/* Tab 3: Working Hours */}
      {activeTab === 'hours' && (
        <form
          onSubmit={handleSaveHours}
          className="rounded-xl border border-slate-200 bg-white overflow-hidden text-xs"
        >
          <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Weekly Operating Hours
              </h3>
              <p className="mt-0.5 text-slate-500">
                Define branch open hours and midday break windows for each day of the week.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="hours-branch-select" className="text-slate-600 font-medium">
                Branch:
              </label>
              <select
                id="hours-branch-select"
                value={selectedHoursBranchId}
                onChange={(e) => setSelectedHoursBranchId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {state.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-6 py-3 font-medium">Day</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Opening Time</th>
                  <th className="px-4 py-3 font-medium">Closing Time</th>
                  <th className="px-4 py-3 font-medium">Break Start</th>
                  <th className="px-6 py-3 font-medium">Break End</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {hoursForm.map((row, index) => (
                  <tr key={row.day} className="hover:bg-slate-50/75">
                    <td className="px-6 py-3 font-medium text-slate-900">
                      {row.day}
                    </td>
                    <td className="px-4 py-3">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.isOpen}
                          onChange={(e) =>
                            updateDayRow(index, { isOpen: e.target.checked })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                        />
                        <span
                          className={
                            row.isOpen ? 'text-emerald-700 font-medium' : 'text-slate-400'
                          }
                        >
                          {row.isOpen ? 'Open' : 'Closed'}
                        </span>
                      </label>
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="time"
                        disabled={!row.isOpen}
                        value={row.openTime}
                        onChange={(e) =>
                          updateDayRow(index, { openTime: e.target.value })
                        }
                        className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="time"
                        disabled={!row.isOpen}
                        value={row.closeTime}
                        onChange={(e) =>
                          updateDayRow(index, { closeTime: e.target.value })
                        }
                        className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="time"
                        disabled={!row.isOpen}
                        value={row.breakStart}
                        onChange={(e) =>
                          updateDayRow(index, { breakStart: e.target.value })
                        }
                        className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                      />
                    </td>
                    <td className="px-6 py-3">
                      <input
                        type="time"
                        disabled={!row.isOpen}
                        value={row.breakEnd}
                        onChange={(e) =>
                          updateDayRow(index, { breakEnd: e.target.value })
                        }
                        className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end border-t border-slate-200 px-6 py-4">
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 transition-colors"
            >
              Save Working Hours
            </button>
          </div>
        </form>
      )}

      {/* Tab 4: Appointment Rules */}
      {activeTab === 'rules' && (
        <form
          onSubmit={handleSaveRules}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-6 text-xs"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Appointment Scheduling{capabilities.diagnosticTests ? ' & Home Collection' : ''} Rules
            </h3>
            <p className="mt-0.5 text-slate-500">
              These values control OPD slot generation{capabilities.diagnosticTests ? ' and diagnostic collection fees' : ''}.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block font-medium text-slate-700">
                Default OPD Slot Duration
              </label>
              <select
                value={rulesForm.slotDurationMinutes}
                onChange={(e) =>
                  setRulesForm({
                    ...rulesForm,
                    slotDurationMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value={10}>10 minutes</option>
                <option value={15}>15 minutes</option>
                <option value={20}>20 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Buffer Between Slots (mins)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={rulesForm.bufferMinutes}
                onChange={(e) =>
                  setRulesForm({
                    ...rulesForm,
                    bufferMinutes: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Max Advance Booking Window (days)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={rulesForm.maxAdvanceBookingDays}
                onChange={(e) =>
                  setRulesForm({
                    ...rulesForm,
                    maxAdvanceBookingDays: Math.max(
                      1,
                      Number(e.target.value) || 1
                    ),
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Walk-In Slot Reserve (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={rulesForm.walkInQuotaPercent}
                onChange={(e) =>
                  setRulesForm({
                    ...rulesForm,
                    walkInQuotaPercent: Math.min(
                      100,
                      Math.max(0, Number(e.target.value) || 0)
                    ),
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Default Visit Type
              </label>
              <select
                value={rulesForm.defaultVisitType}
                onChange={(e) =>
                  setRulesForm({
                    ...rulesForm,
                    defaultVisitType: e.target
                      .value as AppointmentSettings['defaultVisitType'],
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="In-Clinic OPD">In-Clinic OPD</option>
                <option value="Follow-Up">Follow-Up</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Same-Day OPD Booking
              </label>
              <label className="mt-2.5 inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rulesForm.allowSameDayBooking}
                  onChange={(e) =>
                    setRulesForm({
                      ...rulesForm,
                      allowSameDayBooking: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                />
                <span className="text-slate-700">
                  Allow same-day appointments
                </span>
              </label>
            </div>
          </div>

          {capabilities.diagnosticTests && capabilities.homeSampleCollection && (
            <div className="border-t border-slate-200 pt-5">
              <h4 className="text-xs font-semibold text-slate-900">
                Diagnostic Home Sample Collection
              </h4>
              <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-3">
                <div>
                  <label className="block font-medium text-slate-700">
                    Service Availability
                  </label>
                  <label className="mt-2.5 inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rulesForm.homeCollectionEnabled}
                      onChange={(e) =>
                        setRulesForm({
                          ...rulesForm,
                          homeCollectionEnabled: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                    <span className="text-slate-700">
                      Enable Home Sample Pickup
                    </span>
                  </label>
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Coverage Radius (km)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    disabled={!rulesForm.homeCollectionEnabled}
                    value={rulesForm.homeCollectionRadiusKm}
                    onChange={(e) =>
                      setRulesForm({
                        ...rulesForm,
                        homeCollectionRadiusKm: Math.max(
                          1,
                          Number(e.target.value) || 5
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 disabled:bg-slate-100 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Home Collection Fee (INR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={!rulesForm.homeCollectionEnabled}
                    value={rulesForm.homeCollectionFeeInr}
                    onChange={(e) =>
                      setRulesForm({
                        ...rulesForm,
                        homeCollectionFeeInr: Math.max(
                          0,
                          Number(e.target.value) || 0
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 disabled:bg-slate-100 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end border-t border-slate-200 pt-4">
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 transition-colors"
            >
              Save Appointment Rules
            </button>
          </div>
        </form>
      )}

      {/* Tab 5: Diagnostic Catalog (Diagnostic Clinics Only) */}
      {activeTab === 'catalog' && capabilities.diagnosticTests && (
        <div className="space-y-6 text-xs">
          <form
            onSubmit={handleAddCatalogTest}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Add Diagnostic Test or Panel
              </h3>
              <p className="mt-0.5 text-slate-500">
                Active tests appear immediately in Diagnostic Bookings for selected branches.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="block font-medium text-slate-700">
                  Test Code *
                </label>
                <input
                  type="text"
                  required
                  value={newTest.code}
                  onChange={(e) =>
                    setNewTest({ ...newTest, code: e.target.value })
                  }
                  placeholder="LAB-VITD"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block font-medium text-slate-700">
                  Test Name *
                </label>
                <input
                  type="text"
                  required
                  value={newTest.name}
                  onChange={(e) =>
                    setNewTest({ ...newTest, name: e.target.value })
                  }
                  placeholder="Vitamin D (25-OH)"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Category
                </label>
                <select
                  value={newTest.category}
                  onChange={(e) =>
                    setNewTest({
                      ...newTest,
                      category: e.target
                        .value as DiagnosticTestCatalogItem['category'],
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="Pathology">Pathology</option>
                  <option value="Radiology">Radiology</option>
                  <option value="Cardiology">Cardiology</option>
                  <option value="Preventive Panel">Preventive Panel</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Price (INR) *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={newTest.priceInr}
                  onChange={(e) =>
                    setNewTest({ ...newTest, priceInr: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="flex flex-wrap items-center gap-6">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newTest.fastingRequired}
                    onChange={(e) =>
                      setNewTest({
                        ...newTest,
                        fastingRequired: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  <span className="text-slate-700">Fasting Required</span>
                </label>

                <label className="inline-flex items-center gap-2">
                  <span className="text-slate-700">TAT (hrs):</span>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={newTest.turnaroundHours}
                    onChange={(e) =>
                      setNewTest({
                        ...newTest,
                        turnaroundHours: e.target.value,
                      })
                    }
                    className="w-16 rounded-md border border-slate-300 px-2 py-1 font-mono text-slate-900"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-700">Branches:</span>
                  {state.branches.map((branch) => {
                    const checked = newTest.branchIds.includes(branch.id);
                    return (
                      <label
                        key={branch.id}
                        className="inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setNewTest((prev) => ({
                              ...prev,
                              branchIds: checked
                                ? prev.branchIds.filter((id) => id !== branch.id)
                                : [...prev.branchIds, branch.id],
                            }))
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                        />
                        <span className="text-slate-600">{branch.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 transition-colors"
              >
                Add Test to Catalog
              </button>
            </div>
          </form>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-3 font-medium">Code</th>
                    <th className="px-4 py-3 font-medium">Test Name</th>
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium">Branches</th>
                    <th className="px-4 py-3 font-medium">Prep & TAT</th>
                    <th className="px-4 py-3 font-medium text-right">Fee</th>
                    <th className="px-5 py-3 font-medium text-right">
                      Availability
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.diagnosticCatalog.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-5 py-8 text-center text-slate-500"
                      >
                        No diagnostic tests configured yet. Add your clinic&apos;s pathology, radiology, or preventive test catalogue above.
                      </td>
                    </tr>
                  ) : (
                    state.diagnosticCatalog.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/75">
                        <td className="px-5 py-3 font-mono font-medium text-slate-700 whitespace-nowrap">
                          {item.code}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {item.name}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {item.category}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {item.branchIds
                            .map((id) => branchMap.get(id)?.name ?? id)
                            .join(', ')}
                        </td>
                        <td className="px-4 py-3 text-slate-600 tabular-nums">
                          {item.fastingRequired ? 'Fasting' : 'Non-fasting'} ·{' '}
                          {item.turnaroundHours}h TAT
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatInr(item.priceInr)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleDiagnosticCatalogActive(item.id)}
                            className={`font-medium ${
                              item.isActive
                                ? 'text-emerald-700 hover:text-emerald-900'
                                : 'text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            {item.isActive ? 'Active' : 'Inactive'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 6: Location-Aware Allocation Rules (Home Collection Clinics Only) */}
      {activeTab === 'allocation' &&
        capabilities.diagnosticTests &&
        capabilities.homeSampleCollection && (
          <div className="space-y-6 text-xs">
            <form
              onSubmit={handleSaveAllocation}
              className="rounded-xl border border-slate-200 bg-white p-6 space-y-6"
            >
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Phlebotomist Allocation & Travel Model (Simulated)
                </h3>
                <p className="mt-0.5 text-slate-500">
                  Configure dispatch timing, simulated travel parameters, and priority scoring weights without hardcoding staff or locations.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="block font-medium text-slate-700">
                    Simulated Reference Clock
                  </label>
                  <input
                    type="time"
                    value={allocationForm.simulatedCurrentTime}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        simulatedCurrentTime: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Sample Collection Duration (mins)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={90}
                    value={allocationForm.collectionDurationMinutes}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        collectionDurationMinutes: Math.max(
                          10,
                          Number(e.target.value) || 25
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Turnaround Buffer (mins)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={45}
                    value={allocationForm.turnaroundBufferMinutes}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        turnaroundBufferMinutes: Math.max(
                          0,
                          Number(e.target.value) || 0
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Base Dispatch Prep (mins)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={allocationForm.baseDispatchMinutes}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        baseDispatchMinutes: Math.max(
                          0,
                          Number(e.target.value) || 0
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Estimated Travel Speed (mins / km)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={1}
                    max={15}
                    value={allocationForm.travelMinutesPerKm}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        travelMinutesPerKm: Math.max(
                          1,
                          Number(e.target.value) || 4.5
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Fallback Inter-Locality Travel (mins)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={allocationForm.fallbackInterLocalityMinutes}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        fallbackInterLocalityMinutes: Math.max(
                          5,
                          Number(e.target.value) || 20
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Travel Time Weight
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={10}
                    value={allocationForm.travelTimeWeight}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        travelTimeWeight: Math.max(
                          0,
                          Number(e.target.value) || 0
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Workload Balance Penalty (per booking)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={30}
                    value={allocationForm.workloadBalanceWeight}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        workloadBalanceWeight: Math.max(
                          0,
                          Number(e.target.value) || 0
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Preferred Area Soft Bonus
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={20}
                    value={allocationForm.preferredZoneBonusPoints}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        preferredZoneBonusPoints: Math.max(
                          0,
                          Number(e.target.value) || 0
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 flex flex-wrap items-center justify-between gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allocationForm.allowCrossZoneAllocation}
                    onChange={(e) =>
                      setAllocationForm({
                        ...allocationForm,
                        allowCrossZoneAllocation: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  <span className="text-slate-700">
                    Allow cross-area dispatch (treat assigned zones as indicative preference only)
                  </span>
                </label>

                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 transition-colors"
                >
                  Save Allocation Rules
                </button>
              </div>
            </form>

            {/* Configurable Simulated Localities */}
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-6 py-4">
                <h3 className="text-sm font-semibold text-slate-900">
                  Simulated Service Localities
                </h3>
                <p className="mt-0.5 text-slate-500">
                  Configurable relative coordinates (km from main centre) used for simulated travel-time estimation.
                </p>
              </div>

              <form
                onSubmit={handleAddLocality}
                className="border-b border-slate-200 bg-slate-50 px-6 py-4 grid grid-cols-1 gap-3 sm:grid-cols-4 items-end"
              >
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700">
                    Locality Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newLocality.name}
                    onChange={(e) =>
                      setNewLocality({ ...newLocality, name: e.target.value })
                    }
                    placeholder="e.g., HSR Layout Sector 2"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">
                    East/West (x km)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={newLocality.xKm}
                    onChange={(e) =>
                      setNewLocality({ ...newLocality, xKm: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <label className="block font-medium text-slate-700">
                      North/South (y km)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={newLocality.yKm}
                      onChange={(e) =>
                        setNewLocality({ ...newLocality, yKm: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg bg-teal-700 px-3.5 py-2 font-medium text-white hover:bg-teal-800 whitespace-nowrap"
                  >
                    Add
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="px-6 py-2.5 font-medium">Locality</th>
                      <th className="px-4 py-2.5 font-medium">Relative X (km)</th>
                      <th className="px-4 py-2.5 font-medium">Relative Y (km)</th>
                      <th className="px-6 py-2.5 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.simulatedLocalities.map((loc) => (
                      <tr key={loc.id}>
                        <td className="px-6 py-2.5 font-medium text-slate-900">
                          {loc.name}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600">
                          {loc.xKm}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600">
                          {loc.yKm}
                        </td>
                        <td className="px-6 py-2.5 text-right">
                          {state.simulatedLocalities.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeSimulatedLocality(loc.id)}
                              className="font-medium text-red-700 hover:text-red-900"
                            >
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

      {/* Tab 7: Clinic Users & Branch Access */}
      {activeTab === 'users' && (
        <div className="space-y-6 text-xs">
          <form
            onSubmit={handleAddUser}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Add Clinic Staff User
              </h3>
              <p className="mt-0.5 text-slate-500">
                Users are isolated strictly to {state.clinic.name}. Production login and role enforcement require server-side authentication.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block font-medium text-slate-700">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={newUser.fullName}
                  onChange={(e) =>
                    setNewUser({ ...newUser, fullName: e.target.value })
                  }
                  placeholder="Staff member name"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Email *
                </label>
                <input
                  type="email"
                  required
                  value={newUser.email}
                  onChange={(e) =>
                    setNewUser({ ...newUser, email: e.target.value })
                  }
                  placeholder="staff@clinic.example"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Phone
                </label>
                <input
                  type="text"
                  value={newUser.phone}
                  onChange={(e) =>
                    setNewUser({ ...newUser, phone: e.target.value })
                  }
                  placeholder="+91 98000 00000"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Role
                </label>
                <select
                  value={newUser.role}
                  onChange={(e) =>
                    setNewUser({
                      ...newUser,
                      role: e.target.value as TenantUserRole,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="Clinic Admin">Clinic Admin</option>
                  <option value="Receptionist">Receptionist</option>
                  <option value="Lab Coordinator">Lab Coordinator</option>
                  <option value="Doctor Coordinator">Doctor Coordinator</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-slate-700">Branch Access:</span>
                {state.branches.map((branch) => {
                  const checked = newUser.branchIds.includes(branch.id);
                  return (
                    <label
                      key={branch.id}
                      className="inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setNewUser((prev) => ({
                            ...prev,
                            branchIds: checked
                              ? prev.branchIds.filter((id) => id !== branch.id)
                              : [...prev.branchIds, branch.id],
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                      />
                      <span className="text-slate-600">{branch.name}</span>
                    </label>
                  );
                })}
              </div>

              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 transition-colors"
              >
                Add User
              </button>
            </div>
          </form>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-3 font-medium">Name</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 font-medium">Branch Scope</th>
                    <th className="px-4 py-3 font-medium">Contact</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.users.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-5 py-8 text-center text-slate-500"
                      >
                        No clinic users added yet. Add your clinic administrator and front-desk receptionists above.
                      </td>
                    </tr>
                  ) : (
                    state.users.map((user) => (
                      <tr key={user.id} className="hover:bg-slate-50/75">
                        <td className="px-5 py-3 font-medium text-slate-900">
                          {user.fullName}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{user.role}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {user.branchIds
                            .map((id) => branchMap.get(id)?.name ?? id)
                            .join(', ')}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          <p>{user.email}</p>
                          <p className="font-mono text-slate-400">{user.phone}</p>
                        </td>
                        <td className="px-4 py-3">
                          <StatusText
                            status={user.isActive ? 'Active' : 'Inactive'}
                          />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleTenantUserStatus(user.id)}
                            className={`font-medium ${
                              user.isActive
                                ? 'text-slate-600 hover:text-red-700'
                                : 'text-emerald-700 hover:text-emerald-900'
                            }`}
                          >
                            {user.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 8: AI Receptionist Configuration */}
      {activeTab === 'conversation' && (
        <form
          onSubmit={handleSaveConversation}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 text-xs"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              AI Receptionist Configuration (Prototype Fields Only)
            </h3>
            <p className="mt-0.5 text-slate-500">
              Stores clinic-scoped greeting, supported languages, and escalation preferences for future voice/messaging integration. Live calling and WhatsApp bots are not enabled in this prototype.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block font-medium text-slate-700">
                Front Desk Display Name *
              </label>
              <input
                type="text"
                required
                value={conversationForm.deskDisplayName}
                onChange={(e) =>
                  setConversationForm({
                    ...conversationForm,
                    deskDisplayName: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Human Reception Escalation Phone
              </label>
              <input
                type="text"
                value={conversationForm.escalationPhone}
                onChange={(e) =>
                  setConversationForm({
                    ...conversationForm,
                    escalationPhone: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-2">
                Supported Reception Languages
              </label>
              <div className="flex flex-wrap gap-2">
                {ALL_LANGUAGES.map((lang) => {
                  const selected =
                    conversationForm.supportedLanguages.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => toggleLanguage(lang)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-teal-700 bg-teal-50 text-teal-800'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {lang}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Opening Greeting Prompt
              </label>
              <textarea
                rows={2}
                value={conversationForm.greetingPrompt}
                onChange={(e) =>
                  setConversationForm({
                    ...conversationForm,
                    greetingPrompt: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                After-Hours Message
              </label>
              <textarea
                rows={2}
                value={conversationForm.afterHoursMessage}
                onChange={(e) =>
                  setConversationForm({
                    ...conversationForm,
                    afterHoursMessage: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={conversationForm.sendBookingSummary}
                  onChange={(e) =>
                    setConversationForm({
                      ...conversationForm,
                      sendBookingSummary: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span className="text-slate-700">
                  Include clinic branch & slot summary in booking confirmation template
                </span>
              </label>
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-200 pt-4">
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 transition-colors"
            >
              Save Conversation Config
            </button>
          </div>
        </form>
      )}

      {/* Add / Edit Branch Modal */}
      <Modal
        isOpen={isBranchModalOpen}
        onClose={() => setIsBranchModalOpen(false)}
        title={editingBranch ? `Edit Branch — ${editingBranch.name}` : 'Add Clinic Branch'}
        subtitle="Configure branch address, phone, diagnostic services, and home collection availability."
      >
        <form onSubmit={handleSaveBranch} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block font-medium text-slate-700">
                Branch Name *
              </label>
              <input
                type="text"
                required
                value={branchForm.name}
                onChange={(e) =>
                  setBranchForm({ ...branchForm, name: e.target.value })
                }
                placeholder="e.g., Koramangala Annex"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Branch Code
              </label>
              <input
                type="text"
                value={branchForm.code}
                onChange={(e) =>
                  setBranchForm({ ...branchForm, code: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Street Address *
              </label>
              <input
                type="text"
                required
                value={branchForm.address}
                onChange={(e) =>
                  setBranchForm({ ...branchForm, address: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Locality / Area *
              </label>
              <input
                type="text"
                required
                value={branchForm.locality}
                onChange={(e) =>
                  setBranchForm({ ...branchForm, locality: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Branch Phone
              </label>
              <input
                type="text"
                value={branchForm.phone}
                onChange={(e) =>
                  setBranchForm({ ...branchForm, phone: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">City</label>
              <input
                type="text"
                value={branchForm.city}
                onChange={(e) =>
                  setBranchForm({ ...branchForm, city: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">PIN Code</label>
              <input
                type="text"
                value={branchForm.pincode}
                onChange={(e) =>
                  setBranchForm({ ...branchForm, pincode: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <p className="font-semibold text-slate-900">Branch Service Flags</p>
              <div className="flex flex-wrap gap-5">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!capabilities.diagnosticTests}
                    checked={
                      capabilities.diagnosticTests &&
                      branchForm.offersDiagnosticServices
                    }
                    onChange={(e) =>
                      setBranchForm({
                        ...branchForm,
                        offersDiagnosticServices: e.target.checked,
                        homeCollectionAvailable: e.target.checked
                          ? branchForm.homeCollectionAvailable
                          : false,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 disabled:opacity-50"
                  />
                  <span className="text-slate-700">Offers Diagnostic Services</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={
                      !capabilities.diagnosticTests ||
                      !capabilities.homeSampleCollection ||
                      !branchForm.offersDiagnosticServices
                    }
                    checked={
                      capabilities.diagnosticTests &&
                      capabilities.homeSampleCollection &&
                      branchForm.offersDiagnosticServices &&
                      branchForm.homeCollectionAvailable
                    }
                    onChange={(e) =>
                      setBranchForm({
                        ...branchForm,
                        homeCollectionAvailable: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 disabled:opacity-50"
                  />
                  <span className="text-slate-700">Home Collection Available</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={branchForm.isActive}
                    onChange={(e) =>
                      setBranchForm({
                        ...branchForm,
                        isActive: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  <span className="text-slate-700">Branch Active</span>
                </label>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setIsBranchModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
            >
              {editingBranch ? 'Save Branch' : 'Add Branch'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
