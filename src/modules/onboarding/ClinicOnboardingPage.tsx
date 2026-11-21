import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  CreateCustomerClinicInput,
  OnboardingBranchDraft,
  OnboardingDoctorDraft,
  OnboardingPhlebotomistDraft,
  OnboardingTestDraft,
  useClinic,
} from '../../context/ClinicContext';
import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_CLINIC_HOURS,
} from '../../data/seedData';
import {
  AUTH_SCHEME_OPTIONS,
  buildCapabilitiesMap,
  CONNECTION_METHOD_OPTIONS,
  createDefaultIntegrationConfig,
  GENERIC_CONNECTOR_TEMPLATES,
  INTEGRATION_CAPABILITY_METADATA,
  SimulatedPrototypeConnector,
} from '../../services/integrations/integrationEngine';
import {
  AppointmentSettings,
  ClinicCapabilities,
  ClinicIntegrationConfig,
  DayOfWeek,
  DiagnosticTestCatalogItem,
  IntegrationAuthScheme,
  IntegrationCapabilityKey,
  IntegrationConnectionMethod,
  OperatingMode,
  Patient,
  PendingMigrationCommit,
  Phlebotomist,
  SubscriptionStatus,
} from '../../types/clinic';
import { formatInr } from '../../utils/formatters';
import { buildMigrationPreviewSummary } from '../../services/migration/patientValidator';
import {
  PatientMigrationWorkflow,
  StagedSoftwareMigrationRequest,
} from '../migration/PatientMigrationWorkflow';

interface ClinicOnboardingPageProps {
  existingClinicId?: string;
  onCancel: () => void;
  onCompleted: () => void;
}

type OnboardingStepId =
  | 'identity'
  | 'services'
  | 'operating_mode'
  | 'integration_setup'
  | 'branches'
  | 'rules'
  | 'doctors'
  | 'catalog'
  | 'phlebotomists'
  | 'patient_import'
  | 'ai_desk';

const ALL_DAYS: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const ALL_LANGUAGES: Patient['preferredLanguage'][] = [
  'English',
  'Hindi',
  'Kannada',
  'Tamil',
  'Marathi',
];

export function ClinicOnboardingPage({
  existingClinicId,
  onCancel,
  onCompleted,
}: ClinicOnboardingPageProps) {
  const { platform, createCustomerClinic, completeClinicOnboarding } =
    useClinic();

  const existingClinic = existingClinicId
    ? platform.clinics.find((c) => c.id === existingClinicId && !c.isDemo)
    : undefined;

  const existingBranches = existingClinic
    ? platform.branches.filter((b) => b.clinicId === existingClinic.id)
    : [];

  const existingAdmin = existingClinic
    ? platform.users.find((u) => u.clinicId === existingClinic.id)
    : undefined;

  // Step 1: Identity & Primary Admin
  const [identity, setIdentity] = useState({
    name: existingClinic?.name ?? '',
    contactPhone: existingClinic?.contactPhone ?? '',
    contactEmail: existingClinic?.contactEmail ?? '',
    address: existingClinic?.address ?? '',
    city: existingClinic?.city ?? '',
    pincode: existingClinic?.pincode ?? '',
    registrationNumber: existingClinic?.registrationNumber ?? '',
    subscriptionStatus:
      (existingClinic?.subscriptionStatus as SubscriptionStatus) ?? 'Trial',
    adminFullName: existingAdmin?.fullName ?? '',
    adminEmail: existingAdmin?.email ?? '',
    adminPhone: existingAdmin?.phone ?? '',
  });

  // Step 3 (stored early so branches & steps adapt cleanly)
  const [capabilities, setCapabilities] = useState<ClinicCapabilities>(
    existingClinic?.capabilities ?? {
      doctorConsultations: true,
      diagnosticTests: false,
      homeSampleCollection: false,
    }
  );

  // Step 2: Branches (starts with one blank branch derived from clinic identity or existing branches)
  const [branches, setBranches] = useState<OnboardingBranchDraft[]>(() => {
    if (existingBranches.length > 0) {
      return existingBranches.map((b) => ({
        tempId: b.id,
        code: b.code,
        name: b.name,
        address: b.address,
        locality: b.locality,
        city: b.city,
        pincode: b.pincode,
        phone: b.phone,
        offersDiagnosticServices: b.offersDiagnosticServices,
        homeCollectionAvailable: b.homeCollectionAvailable,
        isPrimary: b.isPrimary,
        operatingHours: b.operatingHours.map((d) => ({ ...d })),
      }));
    }
    return [
      {
        tempId: 'branch-1',
        code: 'BR-01',
        name: '',
        address: '',
        locality: '',
        city: '',
        pincode: '',
        phone: '',
        offersDiagnosticServices: false,
        homeCollectionAvailable: false,
        isPrimary: true,
        operatingHours: DEFAULT_CLINIC_HOURS.map((d) => ({ ...d })),
      },
    ];
  });

  // Step 4: Appointment Rules
  const [appointmentRules, setAppointmentRules] =
    useState<AppointmentSettings>(() => ({
      ...DEFAULT_APPOINTMENT_SETTINGS,
      homeCollectionEnabled:
        capabilities.diagnosticTests && capabilities.homeSampleCollection,
    }));

  // Step 5: Customer-entered Doctors (starts empty)
  const [doctors, setDoctors] = useState<OnboardingDoctorDraft[]>([]);
  const [docDraft, setDocDraft] = useState<{
    branchTempId: string;
    name: string;
    qualification: string;
    specialization: string;
    consultationFeeInr: string;
    roomNumber: string;
    workingDays: DayOfWeek[];
    opdStartTime: string;
    opdEndTime: string;
    slotDurationMinutes: string;
    phone: string;
  }>({
    branchTempId: branches[0]?.tempId ?? 'branch-1',
    name: '',
    qualification: '',
    specialization: '',
    consultationFeeInr: '500',
    roomNumber: '',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    opdStartTime: '09:30',
    opdEndTime: '17:30',
    slotDurationMinutes: '15',
    phone: '',
  });

  // Step 6: Customer-entered Diagnostic Catalog (starts empty)
  const [tests, setTests] = useState<OnboardingTestDraft[]>([]);
  const [testDraft, setTestDraft] = useState<{
    code: string;
    name: string;
    category: DiagnosticTestCatalogItem['category'];
    priceInr: string;
    fastingRequired: boolean;
    turnaroundHours: string;
    branchTempIds: string[];
  }>({
    code: '',
    name: '',
    category: 'Pathology',
    priceInr: '',
    fastingRequired: false,
    turnaroundHours: '12',
    branchTempIds: branches.map((b) => b.tempId),
  });

  // Step 7: Customer-entered Phlebotomists (starts empty)
  const [phlebotomists, setPhlebotomists] = useState<
    OnboardingPhlebotomistDraft[]
  >([]);
  const [phlebDraft, setPhlebDraft] = useState<{
    branchTempId: string;
    name: string;
    phone: string;
    zonesInput: string;
    currentLocation: string;
    shiftStart: string;
    shiftEnd: string;
    vehicleType: Phlebotomist['vehicleType'];
  }>({
    branchTempId: branches[0]?.tempId ?? 'branch-1',
    name: '',
    phone: '',
    zonesInput: '',
    currentLocation: '',
    shiftStart: '07:00',
    shiftEnd: '15:00',
    vehicleType: 'Two-Wheeler',
  });

  // Step 8: Optional Existing Patient Import & Assisted Migration Request
  const [pendingMigration, setPendingMigration] =
    useState<PendingMigrationCommit | null>(null);
  const [stagedSoftwareRequest, setStagedSoftwareRequest] =
    useState<StagedSoftwareMigrationRequest | null>(null);

  // Step 9: AI Receptionist Configuration
  const [aiDesk, setAiDesk] = useState({
    deskDisplayName: '',
    supportedLanguages: ['English', 'Hindi'] as Patient['preferredLanguage'][],
    greetingPrompt: '',
    afterHoursMessage: '',
    escalationPhone: '',
    sendBookingSummary: true,
  });

  // Step 3B: Customer Operating Mode & Optional Integration Setup
  const [operatingMode, setOperatingMode] = useState<OperatingMode>(
    existingClinic?.operatingMode ?? 'standalone'
  );
  const [integrationDraft, setIntegrationDraft] =
    useState<ClinicIntegrationConfig>(() =>
      createDefaultIntegrationConfig(existingClinic?.id ?? 'onboarding-draft')
    );
  const [integrationTestResult, setIntegrationTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [stepIndex, setStepIndex] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visibleSteps = useMemo(() => {
    const list: Array<{ id: OnboardingStepId; title: string; optional?: boolean }> =
      [
        { id: 'identity', title: 'Clinic & Admin' },
        { id: 'services', title: 'Services' },
        { id: 'operating_mode', title: 'Operating Mode' },
      ];
    if (operatingMode === 'connected') {
      list.push({ id: 'integration_setup', title: 'Software Connection' });
    }
    list.push({ id: 'branches', title: 'Branches & Hours' });
    list.push({ id: 'rules', title: 'Scheduling Rules' });
    if (capabilities.doctorConsultations) {
      list.push({ id: 'doctors', title: 'Doctors', optional: true });
    }
    if (capabilities.diagnosticTests) {
      list.push({ id: 'catalog', title: 'Test Catalog', optional: true });
    }
    if (capabilities.diagnosticTests && capabilities.homeSampleCollection) {
      list.push({
        id: 'phlebotomists',
        title: 'Phlebotomists',
        optional: true,
      });
    }
    list.push({
      id: 'patient_import',
      title: 'Bring Your Existing Patient Records',
      optional: true,
    });
    list.push({ id: 'ai_desk', title: 'AI Receptionist' });
    return list;
  }, [capabilities, operatingMode]);

  const currentStep = visibleSteps[Math.min(stepIndex, visibleSteps.length - 1)];

  const syncPrimaryBranchFromIdentity = () => {
    setBranches((prev) =>
      prev.map((b, i) =>
        i === 0
          ? {
              ...b,
              name: b.name || `${identity.city.trim() || 'Main'} Branch`,
              address: b.address || identity.address.trim(),
              locality: b.locality || identity.city.trim(),
              city: b.city || identity.city.trim(),
              pincode: b.pincode || identity.pincode.trim(),
              phone: b.phone || identity.contactPhone.trim(),
            }
          : b
      )
    );
  };

  const handleToggleCapability = (key: keyof ClinicCapabilities) => {
    setCapabilities((prev) => {
      const next: ClinicCapabilities = {
        ...prev,
        [key]: !prev[key],
      };
      if (key === 'diagnosticTests' && !next.diagnosticTests) {
        next.homeSampleCollection = false;
      }
      setBranches((bList) =>
        bList.map((b) => ({
          ...b,
          offersDiagnosticServices: next.diagnosticTests,
          homeCollectionAvailable:
            next.diagnosticTests && next.homeSampleCollection,
        }))
      );
      setAppointmentRules((rules) => ({
        ...rules,
        homeCollectionEnabled:
          next.diagnosticTests && next.homeSampleCollection,
      }));
      return next;
    });
  };

  const handleNext = () => {
    setErrorMsg(null);
    if (currentStep.id === 'identity') {
      if (
        !identity.name.trim() ||
        !identity.contactPhone.trim() ||
        !identity.city.trim() ||
        !identity.adminFullName.trim()
      ) {
        setErrorMsg(
          'Please enter the clinic name, contact phone, city, and primary admin name.'
        );
        return;
      }
      syncPrimaryBranchFromIdentity();
      if (!aiDesk.deskDisplayName) {
        setAiDesk((prev) => ({
          ...prev,
          deskDisplayName: `${identity.name.trim()} Front Desk`,
          escalationPhone: prev.escalationPhone || identity.contactPhone.trim(),
          greetingPrompt:
            prev.greetingPrompt ||
            `Namaste, welcome to ${identity.name.trim()}. How may we assist you today?`,
          afterHoursMessage:
            prev.afterHoursMessage ||
            `${identity.name.trim()} desk hours have closed for today. Please call back during clinic hours.`,
        }));
      }
    }

    if (currentStep.id === 'services') {
      if (
        !capabilities.doctorConsultations &&
        !capabilities.diagnosticTests
      ) {
        setErrorMsg(
          'Enable at least one service module (Doctor Consultations or Diagnostic Tests).'
        );
        return;
      }
    }

    if (currentStep.id === 'integration_setup') {
      if (
        !integrationDraft.softwareName.trim() ||
        !integrationDraft.providerCategory.trim()
      ) {
        setErrorMsg(
          'Please enter your existing software provider category and software name to configure Connected Mode.'
        );
        return;
      }
    }

    if (currentStep.id === 'branches') {
      const invalid = branches.some(
        (b) => !b.name.trim() || !b.locality.trim() || !b.city.trim()
      );
      if (branches.length === 0 || invalid) {
        setErrorMsg(
          'Each branch requires a branch name, locality/area, and city.'
        );
        return;
      }
      setDocDraft((prev) => ({
        ...prev,
        branchTempId: branches[0].tempId,
      }));
      setTestDraft((prev) => ({
        ...prev,
        branchTempIds: branches.map((b) => b.tempId),
      }));
      setPhlebDraft((prev) => ({
        ...prev,
        branchTempId: branches[0].tempId,
        currentLocation: prev.currentLocation || branches[0].locality,
      }));
    }

    setStepIndex((i) => Math.min(i + 1, visibleSteps.length - 1));
  };

  const handleBack = () => {
    setErrorMsg(null);
    setStepIndex((i) => Math.max(0, i - 1));
  };

  const addBranchDraft = () => {
    const nextIdx = branches.length + 1;
    const tempId = `branch-${Date.now()}-${nextIdx}`;
    setBranches((prev) => [
      ...prev,
      {
        tempId,
        code: `BR-0${nextIdx}`,
        name: '',
        address: '',
        locality: '',
        city: identity.city.trim(),
        pincode: '',
        phone: identity.contactPhone.trim(),
        offersDiagnosticServices: capabilities.diagnosticTests,
        homeCollectionAvailable:
          capabilities.diagnosticTests && capabilities.homeSampleCollection,
        isPrimary: false,
        operatingHours: DEFAULT_CLINIC_HOURS.map((d) => ({ ...d })),
      },
    ]);
  };

  const addDoctorToOnboarding = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docDraft.name.trim() || !docDraft.specialization.trim()) return;
    setDoctors((prev) => [
      ...prev,
      {
        branchTempId: docDraft.branchTempId || branches[0].tempId,
        name: docDraft.name.trim(),
        qualification: docDraft.qualification.trim() || 'MBBS',
        specialization: docDraft.specialization.trim(),
        consultationFeeInr: Math.max(
          0,
          Number(docDraft.consultationFeeInr) || 0
        ),
        roomNumber: docDraft.roomNumber.trim() || 'OPD 1',
        workingDays:
          docDraft.workingDays.length > 0 ? docDraft.workingDays : ['Monday'],
        opdStartTime: docDraft.opdStartTime,
        opdEndTime: docDraft.opdEndTime,
        slotDurationMinutes: Math.max(
          5,
          Number(docDraft.slotDurationMinutes) || 15
        ),
        phone: docDraft.phone.trim(),
      },
    ]);
    setDocDraft((prev) => ({
      ...prev,
      name: '',
      qualification: '',
      specialization: '',
      roomNumber: '',
      phone: '',
    }));
  };

  const addTestToOnboarding = (e: React.FormEvent) => {
    e.preventDefault();
    if (!testDraft.code.trim() || !testDraft.name.trim()) return;
    setTests((prev) => [
      ...prev,
      {
        code: testDraft.code.trim().toUpperCase(),
        name: testDraft.name.trim(),
        category: testDraft.category,
        priceInr: Math.max(0, Number(testDraft.priceInr) || 0),
        fastingRequired: testDraft.fastingRequired,
        turnaroundHours: Math.max(1, Number(testDraft.turnaroundHours) || 6),
        branchTempIds:
          testDraft.branchTempIds.length > 0
            ? testDraft.branchTempIds
            : branches.map((b) => b.tempId),
      },
    ]);
    setTestDraft((prev) => ({
      ...prev,
      code: '',
      name: '',
      priceInr: '',
    }));
  };

  const addPhlebToOnboarding = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phlebDraft.name.trim() || !phlebDraft.phone.trim()) return;
    const zones = phlebDraft.zonesInput
      .split(',')
      .map((z) => z.trim())
      .filter(Boolean);
    const branchLoc =
      branches.find((b) => b.tempId === phlebDraft.branchTempId)?.locality ??
      branches[0]?.locality ??
      identity.city;
    const loc = phlebDraft.currentLocation.trim() || branchLoc;

    setPhlebotomists((prev) => [
      ...prev,
      {
        branchTempId: phlebDraft.branchTempId || branches[0].tempId,
        name: phlebDraft.name.trim(),
        phone: phlebDraft.phone.trim(),
        assignedZones: zones.length > 0 ? zones : [loc],
        currentLocation: loc,
        shiftStart: phlebDraft.shiftStart,
        shiftEnd: phlebDraft.shiftEnd,
        vehicleType: phlebDraft.vehicleType,
      },
    ]);
    setPhlebDraft((prev) => ({
      ...prev,
      name: '',
      phone: '',
      zonesInput: '',
    }));
  };

  const buildPayload = (onboardingCompleted: boolean): CreateCustomerClinicInput => ({
    name: identity.name.trim(),
    clinicType: capabilities.diagnosticTests
      ? 'Clinic with Diagnostic Centre'
      : 'Independent Clinic',
    operatingMode,
    contactPhone: identity.contactPhone.trim(),
    contactEmail: identity.contactEmail.trim(),
    address: identity.address.trim(),
    city: identity.city.trim(),
    pincode: identity.pincode.trim(),
    registrationNumber: identity.registrationNumber.trim(),
    subscriptionStatus: identity.subscriptionStatus,
    capabilities,
    onboardingCompleted,
    adminUser: {
      fullName: identity.adminFullName.trim(),
      email: identity.adminEmail.trim() || identity.contactEmail.trim(),
      phone: identity.adminPhone.trim() || identity.contactPhone.trim(),
    },
    branches,
    appointmentSettings: appointmentRules,
    doctors,
    diagnosticCatalog: tests,
    phlebotomists,
    conversationConfig: {
      deskDisplayName:
        aiDesk.deskDisplayName.trim() || `${identity.name.trim()} Front Desk`,
      supportedLanguages: aiDesk.supportedLanguages,
      greetingPrompt:
        aiDesk.greetingPrompt.trim() ||
        `Namaste, welcome to ${identity.name.trim()}. How may we assist you today?`,
      afterHoursMessage:
        aiDesk.afterHoursMessage.trim() ||
        `${identity.name.trim()} reception is currently closed.`,
      escalationPhone:
        aiDesk.escalationPhone.trim() || identity.contactPhone.trim(),
      sendBookingSummary: aiDesk.sendBookingSummary,
    },
    initialMigration: pendingMigration ?? undefined,
    initialSoftwareMigrationRequest: stagedSoftwareRequest ?? undefined,
    initialIntegrationConfig:
      operatingMode === 'connected' ? integrationDraft : undefined,
  });

  const handleFinish = () => {
    setErrorMsg(null);
    const payload = buildPayload(true);
    if (existingClinic) {
      completeClinicOnboarding(existingClinic.id, payload);
    } else {
      createCustomerClinic(payload);
    }
    onCompleted();
  };

  const toggleLanguage = (lang: Patient['preferredLanguage']) => {
    setAiDesk((prev) => {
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-teal-700">
            Customer Clinic Onboarding
          </p>
          <h2 className="mt-1 font-display text-xl font-semibold text-slate-900">
            {existingClinic
              ? `Complete Setup — ${existingClinic.name}`
              : 'Onboard New Customer Clinic'}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Customer clinics start with zero preloaded patients, doctors, tests, or bookings. Supply only the services and staff your clinic operates.
          </p>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Cancel</span>
        </button>
      </div>

      {/* Stepper Rail */}
      <div className="rounded-xl border border-slate-200 bg-white px-5 py-3.5 overflow-x-auto">
        <div className="flex items-center gap-3 min-w-max text-xs">
          {visibleSteps.map((step, idx) => {
            const isCurrent = idx === stepIndex;
            const isDone = idx < stepIndex;
            return (
              <div key={step.id} className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (idx < stepIndex) setStepIndex(idx);
                  }}
                  disabled={idx > stepIndex}
                  className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${
                    isCurrent
                      ? 'text-teal-700 font-semibold'
                      : isDone
                      ? 'text-emerald-700 hover:text-emerald-900'
                      : 'text-slate-400 cursor-default'
                  }`}
                >
                  <span className="font-mono tabular-nums">
                    {isDone ? (
                      <Check className="h-3.5 w-3.5 inline" aria-hidden="true" />
                    ) : (
                      `${idx + 1}.`
                    )}
                  </span>
                  <span>{step.title}</span>
                  {step.optional && (
                    <span className="text-slate-400 font-normal">(Optional)</span>
                  )}
                </button>
                {idx < visibleSteps.length - 1 && (
                  <span className="text-slate-300" aria-hidden="true">
                    /
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-xs text-red-800"
        >
          {errorMsg}
        </div>
      )}

      {/* Step Panels */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs space-y-6">
        {currentStep.id === 'identity' && (
          <div className="space-y-6">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                1. Clinic Identity, Contact Details & Primary Admin User
              </h3>
              <p className="mt-0.5 text-slate-500">
                Enter the clinic’s legal/operational identity and primary administrator account.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700">
                  Clinic / Diagnostic Centre Name *
                </label>
                <input
                  type="text"
                  required
                  value={identity.name}
                  onChange={(e) =>
                    setIdentity({ ...identity, name: e.target.value })
                  }
                  placeholder="e.g., Shanti Polyclinic & Lab"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Primary Contact Phone *
                </label>
                <input
                  type="text"
                  required
                  value={identity.contactPhone}
                  onChange={(e) =>
                    setIdentity({ ...identity, contactPhone: e.target.value })
                  }
                  placeholder="+91 98000 00000"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Administration Email
                </label>
                <input
                  type="email"
                  value={identity.contactEmail}
                  onChange={(e) =>
                    setIdentity({ ...identity, contactEmail: e.target.value })
                  }
                  placeholder="desk@yourclinic.example"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700">
                  Head Office Street Address
                </label>
                <input
                  type="text"
                  value={identity.address}
                  onChange={(e) =>
                    setIdentity({ ...identity, address: e.target.value })
                  }
                  placeholder="Street, Landmark, Area"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  City *
                </label>
                <input
                  type="text"
                  required
                  value={identity.city}
                  onChange={(e) =>
                    setIdentity({ ...identity, city: e.target.value })
                  }
                  placeholder="e.g., Pune / Jaipur / Kochi"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  PIN Code
                </label>
                <input
                  type="text"
                  value={identity.pincode}
                  onChange={(e) =>
                    setIdentity({ ...identity, pincode: e.target.value })
                  }
                  placeholder="6-digit PIN"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Clinical Establishment / Reg ID (Optional)
                </label>
                <input
                  type="text"
                  value={identity.registrationNumber}
                  onChange={(e) =>
                    setIdentity({
                      ...identity,
                      registrationNumber: e.target.value,
                    })
                  }
                  placeholder="Clinic registration code"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Subscription Plan (Prototype)
                </label>
                <select
                  value={identity.subscriptionStatus}
                  onChange={(e) =>
                    setIdentity({
                      ...identity,
                      subscriptionStatus: e.target.value as SubscriptionStatus,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="Trial">Trial</option>
                  <option value="Active">Active</option>
                </select>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-5 space-y-4">
              <h4 className="text-xs font-semibold text-slate-900">
                Primary Clinic Administrator Account
              </h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block font-medium text-slate-700">
                    Admin Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={identity.adminFullName}
                    onChange={(e) =>
                      setIdentity({
                        ...identity,
                        adminFullName: e.target.value,
                      })
                    }
                    placeholder="e.g., Dr. Sunita Verma"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">
                    Admin Email
                  </label>
                  <input
                    type="email"
                    value={identity.adminEmail}
                    onChange={(e) =>
                      setIdentity({ ...identity, adminEmail: e.target.value })
                    }
                    placeholder="admin@yourclinic.example"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">
                    Admin Phone
                  </label>
                  <input
                    type="text"
                    value={identity.adminPhone}
                    onChange={(e) =>
                      setIdentity({ ...identity, adminPhone: e.target.value })
                    }
                    placeholder="+91 98000 00001"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {currentStep.id === 'services' && (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                2. Modular Service Activation
              </h3>
              <p className="mt-0.5 text-slate-500">
                Select which operational modules this clinic subscribes to. Disabled modules and onboarding steps are automatically hidden.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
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
                  <p className="mt-1 text-slate-500 leading-relaxed">
                    OPD doctor schedules, consultation fees, and appointment queue management.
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
                    Diagnostic Services
                  </p>
                  <p className="mt-1 text-slate-500 leading-relaxed">
                    Clinic-maintained pathology/radiology test catalogue and walk-in diagnostic bookings.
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
                  onChange={() =>
                    handleToggleCapability('homeSampleCollection')
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <div>
                  <p className="font-semibold text-slate-900">
                    Home Sample Collection
                  </p>
                  <p className="mt-1 text-slate-500 leading-relaxed">
                    Phlebotomist shift roster, location-aware dispatch, and field sample tracking.
                  </p>
                </div>
              </label>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-slate-700">
              Configured clinic classification:{' '}
              <span className="font-semibold text-slate-900">
                {capabilities.diagnosticTests
                  ? 'Clinic with Diagnostic Centre'
                  : 'Independent Clinic'}
              </span>
            </div>
          </div>
        )}

        {currentStep.id === 'operating_mode' && (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Choose Your Clinic Operating Mode
              </h3>
              <p className="mt-0.5 text-slate-500">
                Select whether your clinic continues using existing management software or manages operations directly inside this platform.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <button
                type="button"
                onClick={() => setOperatingMode('connected')}
                className={`text-left rounded-lg border p-5 transition-colors space-y-2 ${
                  operatingMode === 'connected'
                    ? 'border-teal-700 bg-teal-50/60'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    Mode A: Connected Mode — Keep Existing Software
                  </span>
                  {operatingMode === 'connected' && (
                    <Check className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                  )}
                </div>
                <p className="text-slate-600 leading-relaxed">
                  Continue using your existing clinic management software. Our AI platform automates patient calls, appointments, enquiries and clinic operations alongside it.
                </p>
                <p className="font-medium text-teal-800">
                  Existing software remains the source of truth for synced records and bookings.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setOperatingMode('standalone')}
                className={`text-left rounded-lg border p-5 transition-colors space-y-2 ${
                  operatingMode === 'standalone'
                    ? 'border-teal-700 bg-teal-50/60'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    Mode B: Standalone Mode — Use Our Clinic Platform
                  </span>
                  {operatingMode === 'standalone' && (
                    <Check className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                  )}
                </div>
                <p className="text-slate-600 leading-relaxed">
                  Manage your patients, doctors, appointments, diagnostics and clinic operations through our platform, with AI automation built in.
                </p>
                <p className="font-medium text-slate-700">
                  All records, schedules, and workflows run natively inside this workspace.
                </p>
              </button>
            </div>
          </div>
        )}

        {currentStep.id === 'integration_setup' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Connect Existing Clinic Management Software
                </h3>
                <p className="mt-0.5 text-slate-500">
                  Specify your existing software, connection method, authorised permissions, and run a simulated prototype connectivity test.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const res = SimulatedPrototypeConnector.testConnection(integrationDraft);
                  const nowIso = new Date().toISOString();
                  setIntegrationDraft((prev) => ({
                    ...prev,
                    syncStatus: res.ok ? 'Connected (Demo Simulation)' : 'Unavailable',
                    lastTestedAt: nowIso,
                    lastSuccessfulSyncAt: res.ok ? nowIso : prev.lastSuccessfulSyncAt,
                    lastErrorMessage: res.ok ? undefined : res.errorMessage,
                  }));
                  setIntegrationTestResult({
                    ok: res.ok,
                    message: res.ok
                      ? `Simulated test passed (${res.data?.latencyMsSimulated}ms simulated, ${res.data?.supportedCount} supported capabilities).`
                      : res.errorMessage || 'Simulated test failed.',
                  });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 font-medium text-white hover:bg-teal-800 whitespace-nowrap self-start sm:self-auto"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Test Connection (Demo Simulation)</span>
              </button>
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-slate-600">
              <ShieldCheck className="h-4 w-4 mt-0.5 shrink-0 text-teal-700" aria-hidden="true" />
              <span>
                Zero raw credentials are stored in the browser. Only backend KMS / secret manager reference aliases are captured here; connection checks execute against the prototype connector simulator.
              </span>
            </div>

            {integrationTestResult && (
              <div
                className={`flex items-center gap-2 rounded-lg border px-4 py-3 ${
                  integrationTestResult.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-900'
                }`}
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{integrationTestResult.message}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700">
                  Generic Connector Profile Template
                </label>
                <select
                  value={integrationDraft.connectorTemplateId}
                  onChange={(e) => {
                    const tpl = GENERIC_CONNECTOR_TEMPLATES.find(
                      (t) => t.id === e.target.value
                    );
                    if (!tpl) return;
                    const supportedSet = new Set(tpl.supportedByDefault);
                    setIntegrationDraft((prev) => ({
                      ...prev,
                      connectorTemplateId: tpl.id,
                      providerCategory: tpl.providerCategory,
                      connectionMethod: tpl.defaultMethod,
                      authPlaceholder: {
                        ...prev.authPlaceholder,
                        authScheme: tpl.defaultAuthScheme,
                        headerName:
                          AUTH_SCHEME_OPTIONS.find(
                            (a) => a.id === tpl.defaultAuthScheme
                          )?.headerDefault ?? 'Authorization',
                      },
                      declaredCapabilities: buildCapabilitiesMap(
                        tpl.supportedByDefault
                      ),
                      writePermissions: {
                        registerPatients: supportedSet.has('patientRegistration'),
                        updatePatientRecords: supportedSet.has('patientRecordUpdates'),
                        createAppointments: supportedSet.has('appointmentCreation'),
                        rescheduleAppointments: supportedSet.has('appointmentRescheduling'),
                        cancelAppointments: supportedSet.has('appointmentCancellation'),
                        createDiagnosticBookings: supportedSet.has('diagnosticBooking'),
                        scheduleHomeCollection: supportedSet.has('homeCollectionScheduling'),
                      },
                    }));
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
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
                  Existing Software Provider Category *
                </label>
                <input
                  type="text"
                  required
                  value={integrationDraft.providerCategory}
                  onChange={(e) =>
                    setIntegrationDraft({
                      ...integrationDraft,
                      providerCategory: e.target.value,
                    })
                  }
                  placeholder="e.g., OPD Clinic Suite / LIMS / Custom EHR"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Software Name *
                </label>
                <input
                  type="text"
                  required
                  value={integrationDraft.softwareName}
                  onChange={(e) =>
                    setIntegrationDraft({
                      ...integrationDraft,
                      softwareName: e.target.value,
                    })
                  }
                  placeholder="Enter your clinic software name"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Connection Method
                </label>
                <select
                  value={integrationDraft.connectionMethod}
                  onChange={(e) =>
                    setIntegrationDraft({
                      ...integrationDraft,
                      connectionMethod: e.target
                        .value as IntegrationConnectionMethod,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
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
                  Authorised Access Scheme & Vault Alias
                </label>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <select
                    value={integrationDraft.authPlaceholder.authScheme}
                    onChange={(e) =>
                      setIntegrationDraft({
                        ...integrationDraft,
                        authPlaceholder: {
                          ...integrationDraft.authPlaceholder,
                          authScheme: e.target.value as IntegrationAuthScheme,
                        },
                      })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-slate-900"
                  >
                    {AUTH_SCHEME_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={integrationDraft.authPlaceholder.vaultSecretReference}
                    onChange={(e) =>
                      setIntegrationDraft({
                        ...integrationDraft,
                        authPlaceholder: {
                          ...integrationDraft.authPlaceholder,
                          vaultSecretReference: e.target.value,
                        },
                      })
                    }
                    placeholder="vault://..."
                    className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-slate-900"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <p className="font-semibold text-slate-900">
                Supported Operations & Authorised Access (Checked Before Every Action)
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {INTEGRATION_CAPABILITY_METADATA.map((cap) => {
                  const isSupported =
                    integrationDraft.declaredCapabilities[cap.key]?.supported ??
                    false;
                  return (
                    <label
                      key={cap.key}
                      className="flex items-start gap-2 rounded border border-slate-200 bg-white px-3 py-2 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={isSupported}
                        onChange={() => {
                          const nextVal = !isSupported;
                          setIntegrationDraft((prev) => ({
                            ...prev,
                            declaredCapabilities: {
                              ...prev.declaredCapabilities,
                              [cap.key]: {
                                ...prev.declaredCapabilities[cap.key],
                                supported: nextVal,
                              },
                            },
                          }));
                        }}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                      />
                      <div>
                        <p className="font-medium text-slate-900">{cap.label}</p>
                        <p className="text-slate-500 uppercase font-mono">
                          {cap.direction} · {cap.category}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {currentStep.id === 'branches' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  3. Branches & Operating Hours
                </h3>
                <p className="mt-0.5 text-slate-500">
                  Configure one or more clinic branches with their own locality, contact phone, weekday hours, and service availability.
                </p>
              </div>
              <button
                type="button"
                onClick={addBranchDraft}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Branch</span>
              </button>
            </div>

            <div className="space-y-4">
              {branches.map((branch, idx) => {
                const monday = branch.operatingHours[0];
                return (
                  <div
                    key={branch.tempId}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <p className="font-semibold text-slate-900">
                        Branch {idx + 1} {idx === 0 ? '(Primary)' : ''}
                      </p>
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setBranches((prev) =>
                              prev.filter((b) => b.tempId !== branch.tempId)
                            )
                          }
                          className="inline-flex items-center gap-1 text-red-700 hover:text-red-900 font-medium"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block font-medium text-slate-700">
                          Branch Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={branch.name}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((b) =>
                                b.tempId === branch.tempId
                                  ? { ...b, name: e.target.value }
                                  : b
                              )
                            )
                          }
                          placeholder="e.g., Main OPD Centre"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700">
                          Locality / Area *
                        </label>
                        <input
                          type="text"
                          required
                          value={branch.locality}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((b) =>
                                b.tempId === branch.tempId
                                  ? { ...b, locality: e.target.value }
                                  : b
                              )
                            )
                          }
                          placeholder="e.g., Sector 14 / Civil Lines"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700">
                          City *
                        </label>
                        <input
                          type="text"
                          required
                          value={branch.city}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((b) =>
                                b.tempId === branch.tempId
                                  ? { ...b, city: e.target.value }
                                  : b
                              )
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block font-medium text-slate-700">
                          Street Address
                        </label>
                        <input
                          type="text"
                          value={branch.address}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((b) =>
                                b.tempId === branch.tempId
                                  ? { ...b, address: e.target.value }
                                  : b
                              )
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700">
                          Branch Phone
                        </label>
                        <input
                          type="text"
                          value={branch.phone}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((b) =>
                                b.tempId === branch.tempId
                                  ? { ...b, phone: e.target.value }
                                  : b
                              )
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700">
                          Weekday Open
                        </label>
                        <input
                          type="time"
                          value={monday?.openTime ?? '09:00'}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((b) =>
                                b.tempId === branch.tempId
                                  ? {
                                      ...b,
                                      operatingHours: b.operatingHours.map((d) =>
                                        d.day !== 'Sunday'
                                          ? { ...d, openTime: e.target.value }
                                          : d
                                      ),
                                    }
                                  : b
                              )
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-700">
                          Weekday Close
                        </label>
                        <input
                          type="time"
                          value={monday?.closeTime ?? '19:00'}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((b) =>
                                b.tempId === branch.tempId
                                  ? {
                                      ...b,
                                      operatingHours: b.operatingHours.map((d) =>
                                        d.day !== 'Sunday'
                                          ? { ...d, closeTime: e.target.value }
                                          : d
                                      ),
                                    }
                                  : b
                              )
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                        />
                      </div>

                      {capabilities.diagnosticTests && (
                        <div className="flex flex-wrap items-center gap-4 pt-4">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={branch.offersDiagnosticServices}
                              onChange={(e) =>
                                setBranches((prev) =>
                                  prev.map((b) =>
                                    b.tempId === branch.tempId
                                      ? {
                                          ...b,
                                          offersDiagnosticServices:
                                            e.target.checked,
                                          homeCollectionAvailable:
                                            e.target.checked
                                              ? b.homeCollectionAvailable
                                              : false,
                                        }
                                      : b
                                  )
                                )
                              }
                              className="h-4 w-4 rounded border-slate-300 text-teal-700"
                            />
                            <span className="text-slate-700">Diagnostics</span>
                          </label>

                          {capabilities.homeSampleCollection && (
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={!branch.offersDiagnosticServices}
                                checked={
                                  branch.offersDiagnosticServices &&
                                  branch.homeCollectionAvailable
                                }
                                onChange={(e) =>
                                  setBranches((prev) =>
                                    prev.map((b) =>
                                      b.tempId === branch.tempId
                                        ? {
                                            ...b,
                                            homeCollectionAvailable:
                                              e.target.checked,
                                          }
                                        : b
                                    )
                                  )
                                }
                                className="h-4 w-4 rounded border-slate-300 text-teal-700 disabled:opacity-50"
                              />
                              <span className="text-slate-700">
                                Home Collection
                              </span>
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {currentStep.id === 'rules' && (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                4. Appointment & Collection Rules
              </h3>
              <p className="mt-0.5 text-slate-500">
                Define slot duration, buffers, walk-in reserves, and clinic-configured home pickup fees.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block font-medium text-slate-700">
                  Default Slot Duration (mins)
                </label>
                <select
                  value={appointmentRules.slotDurationMinutes}
                  onChange={(e) =>
                    setAppointmentRules({
                      ...appointmentRules,
                      slotDurationMinutes: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900"
                >
                  <option value={10}>10 mins</option>
                  <option value={15}>15 mins</option>
                  <option value={20}>20 mins</option>
                  <option value={30}>30 mins</option>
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
                  value={appointmentRules.bufferMinutes}
                  onChange={(e) =>
                    setAppointmentRules({
                      ...appointmentRules,
                      bufferMinutes: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Max Advance Window (days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={appointmentRules.maxAdvanceBookingDays}
                  onChange={(e) =>
                    setAppointmentRules({
                      ...appointmentRules,
                      maxAdvanceBookingDays: Math.max(
                        1,
                        Number(e.target.value) || 1
                      ),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Walk-In Reserve (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={appointmentRules.walkInQuotaPercent}
                  onChange={(e) =>
                    setAppointmentRules({
                      ...appointmentRules,
                      walkInQuotaPercent: Math.min(
                        100,
                        Math.max(0, Number(e.target.value) || 0)
                      ),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900"
                />
              </div>

              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={appointmentRules.allowSameDayBooking}
                    onChange={(e) =>
                      setAppointmentRules({
                        ...appointmentRules,
                        allowSameDayBooking: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  <span className="text-slate-700">
                    Allow same-day booking
                  </span>
                </label>
              </div>
            </div>

            {capabilities.diagnosticTests && capabilities.homeSampleCollection && (
              <div className="border-t border-slate-200 pt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block font-medium text-slate-700">
                    Home Collection Radius (km)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={appointmentRules.homeCollectionRadiusKm}
                    onChange={(e) =>
                      setAppointmentRules({
                        ...appointmentRules,
                        homeCollectionRadiusKm: Math.max(
                          1,
                          Number(e.target.value) || 5
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">
                    Home Collection Fee (INR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={appointmentRules.homeCollectionFeeInr}
                    onChange={(e) =>
                      setAppointmentRules({
                        ...appointmentRules,
                        homeCollectionFeeInr: Math.max(
                          0,
                          Number(e.target.value) || 0
                        ),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {currentStep.id === 'doctors' && (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Doctors & OPD Schedules (Optional — Starts Empty)
              </h3>
              <p className="mt-0.5 text-slate-500">
                Add your clinic’s doctors now, or skip and manage your roster later inside the Doctors module.
              </p>
            </div>

            <form
              onSubmit={addDoctorToOnboarding}
              className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block font-medium text-slate-700">
                    Doctor Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={docDraft.name}
                    onChange={(e) =>
                      setDocDraft({ ...docDraft, name: e.target.value })
                    }
                    placeholder="e.g., Dr. Anil Kulkarni"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">
                    Specialization *
                  </label>
                  <input
                    type="text"
                    required
                    value={docDraft.specialization}
                    onChange={(e) =>
                      setDocDraft({
                        ...docDraft,
                        specialization: e.target.value,
                      })
                    }
                    placeholder="e.g., General Medicine"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">
                    Branch
                  </label>
                  <select
                    value={docDraft.branchTempId}
                    onChange={(e) =>
                      setDocDraft({
                        ...docDraft,
                        branchTempId: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  >
                    {branches.map((b) => (
                      <option key={b.tempId} value={b.tempId}>
                        {b.name || 'Main Branch'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700">
                    Consultation Fee (INR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={docDraft.consultationFeeInr}
                    onChange={(e) =>
                      setDocDraft({
                        ...docDraft,
                        consultationFeeInr: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">
                    OPD Hours
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="time"
                      value={docDraft.opdStartTime}
                      onChange={(e) =>
                        setDocDraft({
                          ...docDraft,
                          opdStartTime: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 font-mono text-slate-900"
                    />
                    <span className="text-slate-400">–</span>
                    <input
                      type="time"
                      value={docDraft.opdEndTime}
                      onChange={(e) =>
                        setDocDraft({ ...docDraft, opdEndTime: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 font-mono text-slate-900"
                    />
                  </div>
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
                  >
                    Add Doctor to List
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {ALL_DAYS.map((day) => {
                  const selected = docDraft.workingDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() =>
                        setDocDraft((prev) => ({
                          ...prev,
                          workingDays: selected
                            ? prev.workingDays.filter((d) => d !== day)
                            : [...prev.workingDays, day],
                        }))
                      }
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                        selected
                          ? 'border-teal-700 bg-teal-50 text-teal-800'
                          : 'border-slate-300 bg-white text-slate-600'
                      }`}
                    >
                      {day.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            </form>

            {doctors.length === 0 ? (
              <p className="text-slate-500">
                No doctors added yet. You can proceed without adding doctors now and configure them later.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {doctors.map((doc, idx) => (
                  <div
                    key={`${doc.name}-${idx}`}
                    className="flex items-center justify-between px-4 py-3"
                  >
                    <div>
                      <p className="font-medium text-slate-900">
                        {doc.name} · {doc.specialization}
                      </p>
                      <p className="text-slate-500 font-mono tabular-nums">
                        {formatInr(doc.consultationFeeInr)} · {doc.opdStartTime}–
                        {doc.opdEndTime}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDoctors((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-red-700 hover:text-red-900 font-medium"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {currentStep.id === 'catalog' && (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Diagnostic Test Catalogue (Optional — Starts Empty)
              </h3>
              <p className="mt-0.5 text-slate-500">
                Enter tests and panels your diagnostic lab offers with clinic-defined pricing, or skip and configure later in Clinic Settings.
              </p>
            </div>

            <form
              onSubmit={addTestToOnboarding}
              className="rounded-lg border border-slate-200 bg-slate-50 p-4 grid grid-cols-1 gap-3 sm:grid-cols-5 items-end"
            >
              <div>
                <label className="block font-medium text-slate-700">
                  Test Code *
                </label>
                <input
                  type="text"
                  required
                  value={testDraft.code}
                  onChange={(e) =>
                    setTestDraft({ ...testDraft, code: e.target.value })
                  }
                  placeholder="e.g., LAB-CBC"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700">
                  Test / Panel Name *
                </label>
                <input
                  type="text"
                  required
                  value={testDraft.name}
                  onChange={(e) =>
                    setTestDraft({ ...testDraft, name: e.target.value })
                  }
                  placeholder="e.g., Complete Blood Count"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Price (INR) *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={testDraft.priceInr}
                  onChange={(e) =>
                    setTestDraft({ ...testDraft, priceInr: e.target.value })
                  }
                  placeholder="400"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
              >
                Add Test
              </button>
            </form>

            {tests.length === 0 ? (
              <p className="text-slate-500">
                No diagnostic tests added yet. You can add tests anytime under Clinic Settings → Diagnostic Catalog.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {tests.map((t, idx) => (
                  <div
                    key={`${t.code}-${idx}`}
                    className="flex items-center justify-between px-4 py-3"
                  >
                    <div>
                      <p className="font-medium text-slate-900">
                        <span className="font-mono text-slate-600">
                          {t.code}
                        </span>{' '}
                        · {t.name}
                      </p>
                      <p className="text-slate-500 font-mono tabular-nums">
                        {formatInr(t.priceInr)} · {t.category}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setTests((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-red-700 hover:text-red-900 font-medium"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {currentStep.id === 'phlebotomists' && (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Phlebotomists & Shifts (Optional — Starts Empty)
              </h3>
              <p className="mt-0.5 text-slate-500">
                Add home-collection staff and their shift hours, or skip and add them later in the Phlebotomists module.
              </p>
            </div>

            <form
              onSubmit={addPhlebToOnboarding}
              className="rounded-lg border border-slate-200 bg-slate-50 p-4 grid grid-cols-1 gap-3 sm:grid-cols-3 items-end"
            >
              <div>
                <label className="block font-medium text-slate-700">
                  Staff Name *
                </label>
                <input
                  type="text"
                  required
                  value={phlebDraft.name}
                  onChange={(e) =>
                    setPhlebDraft({ ...phlebDraft, name: e.target.value })
                  }
                  placeholder="e.g., Manoj Pawar"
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
                  value={phlebDraft.phone}
                  onChange={(e) =>
                    setPhlebDraft({ ...phlebDraft, phone: e.target.value })
                  }
                  placeholder="+91 98000 00000"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Starting Location / Locality
                </label>
                <input
                  type="text"
                  value={phlebDraft.currentLocation}
                  onChange={(e) =>
                    setPhlebDraft({
                      ...phlebDraft,
                      currentLocation: e.target.value,
                    })
                  }
                  placeholder={branches[0]?.locality || 'Branch locality'}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Shift Start
                </label>
                <input
                  type="time"
                  value={phlebDraft.shiftStart}
                  onChange={(e) =>
                    setPhlebDraft({ ...phlebDraft, shiftStart: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Shift End
                </label>
                <input
                  type="time"
                  value={phlebDraft.shiftEnd}
                  onChange={(e) =>
                    setPhlebDraft({ ...phlebDraft, shiftEnd: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
              >
                Add Phlebotomist
              </button>
            </form>

            {phlebotomists.length === 0 ? (
              <p className="text-slate-500">
                No phlebotomists added yet. You can add staff anytime in the Phlebotomists workspace.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {phlebotomists.map((p, idx) => (
                  <div
                    key={`${p.name}-${idx}`}
                    className="flex items-center justify-between px-4 py-3"
                  >
                    <div>
                      <p className="font-medium text-slate-900">
                        {p.name} · {p.currentLocation}
                      </p>
                      <p className="text-slate-500 font-mono tabular-nums">
                        {p.phone} · Shift {p.shiftStart}–{p.shiftEnd}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPhlebotomists((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                      className="text-red-700 hover:text-red-900 font-medium"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {currentStep.id === 'patient_import' && (
          <div className="space-y-4">
            <PatientMigrationWorkflow
              mode="onboarding"
              clinicIdForPreview={existingClinic?.id ?? 'onboarding-preview'}
              clinicName={identity.name.trim() || 'Your Clinic'}
              branches={branches.map((b) => ({
                id: b.tempId,
                name: b.name || 'Main Branch',
                locality: b.locality || identity.city,
              }))}
              defaultBranchId={branches[0]?.tempId ?? 'branch-1'}
              defaultAdministratorName={
                identity.adminFullName.trim() || 'Clinic Administrator'
              }
              defaultContactEmail={identity.contactEmail.trim()}
              defaultContactPhone={identity.contactPhone.trim()}
              existingPatients={
                existingClinic
                  ? platform.patients.filter(
                      (p) => p.clinicId === existingClinic.id
                    )
                  : []
              }
              stagedOnboardingMigration={pendingMigration}
              stagedSoftwareRequest={stagedSoftwareRequest}
              onStageOnboardingMigration={setPendingMigration}
              onStageSoftwareRequest={setStagedSoftwareRequest}
              onSkipOnboardingImport={() => {
                setPendingMigration(null);
                setStepIndex((i) => Math.min(i + 1, visibleSteps.length - 1));
              }}
            />
          </div>
        )}

        {currentStep.id === 'ai_desk' && (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                AI Receptionist Configuration (Prototype Fields)
              </h3>
              <p className="mt-0.5 text-slate-500">
                Configure how the clinic’s front desk greets callers and handles after-hours requests. Voice calling and WhatsApp channels remain inactive in this prototype.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">
                  Desk Display Name
                </label>
                <input
                  type="text"
                  value={aiDesk.deskDisplayName}
                  onChange={(e) =>
                    setAiDesk({ ...aiDesk, deskDisplayName: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Human Reception Escalation Phone
                </label>
                <input
                  type="text"
                  value={aiDesk.escalationPhone}
                  onChange={(e) =>
                    setAiDesk({ ...aiDesk, escalationPhone: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-2">
                  Supported Reception Languages
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALL_LANGUAGES.map((lang) => {
                    const selected = aiDesk.supportedLanguages.includes(lang);
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => toggleLanguage(lang)}
                        className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                          selected
                            ? 'border-teal-700 bg-teal-50 text-teal-800'
                            : 'border-slate-300 bg-white text-slate-600'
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
                  value={aiDesk.greetingPrompt}
                  onChange={(e) =>
                    setAiDesk({ ...aiDesk, greetingPrompt: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700">
                  After-Hours Message
                </label>
                <textarea
                  rows={2}
                  value={aiDesk.afterHoursMessage}
                  onChange={(e) =>
                    setAiDesk({ ...aiDesk, afterHoursMessage: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-slate-700 space-y-1">
              <p className="font-semibold text-slate-900">
                Onboarding Summary for {identity.name || 'Customer Clinic'}
              </p>
              <p>
                {operatingMode === 'connected'
                  ? `Connected Mode (${integrationDraft.softwareName || 'External Software'})`
                  : 'Standalone Mode'}{' '}
                · {branches.length} {branches.length === 1 ? 'branch' : 'branches'}{' '}
                ·{' '}
                {capabilities.doctorConsultations
                  ? `${doctors.length} doctors`
                  : 'Consultations off'}{' '}
                ·{' '}
                {capabilities.diagnosticTests
                  ? `${tests.length} diagnostic tests`
                  : 'Diagnostics off'}{' '}
                ·{' '}
                {capabilities.diagnosticTests &&
                capabilities.homeSampleCollection
                  ? `${phlebotomists.length} phlebotomists`
                  : 'Home collection off'}{' '}
                ·{' '}
                {pendingMigration
                  ? `${buildMigrationPreviewSummary(pendingMigration.evaluatedRows, pendingMigration.resolutions).readyForImportCount} migrated patients (${pendingMigration.sourceReference})`
                  : stagedSoftwareRequest
                    ? `Assisted migration requested (${stagedSoftwareRequest.softwareName})`
                    : '0 preloaded patients/bookings'}
              </p>
            </div>
          </div>
        )}

        {/* Footer Controls */}
        <div className="flex items-center justify-between border-t border-slate-200 pt-5">
          <button
            type="button"
            onClick={handleBack}
            disabled={stepIndex === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>

          {stepIndex < visibleSteps.length - 1 ? (
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-5 py-2 font-medium text-white hover:bg-teal-800"
            >
              <span>Continue</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-5 py-2 font-medium text-white hover:bg-teal-800"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Create Clinic Workspace</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
