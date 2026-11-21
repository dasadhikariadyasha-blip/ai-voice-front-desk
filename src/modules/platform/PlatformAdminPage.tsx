import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Plus,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { StatusText } from '../../components/common/StatusText';
import { useClinic } from '../../context/ClinicContext';
import { DEFAULT_CLINIC_HOURS } from '../../data/seedData';
import {
  ClinicCapabilities,
  ClinicType,
  SubscriptionStatus,
} from '../../types/clinic';

interface PlatformAdminPageProps {
  onEnterClinicWorkspace: () => void;
  onStartOnboarding: (existingClinicId?: string) => void;
}

export function PlatformAdminPage({
  onEnterClinicWorkspace,
  onStartOnboarding,
}: PlatformAdminPageProps) {
  const {
    platform,
    switchClinic,
    setClinicActiveStatus,
    setClinicSubscriptionStatus,
    createCustomerClinic,
    resetDemoEnvironment,
  } = useClinic();

  const [isProvisionBlankOpen, setIsProvisionBlankOpen] = useState(false);
  const [environmentFilter, setEnvironmentFilter] = useState<
    'All' | 'Customer' | 'Demo'
  >('All');

  const [blankForm, setBlankForm] = useState<{
    name: string;
    contactPhone: string;
    contactEmail: string;
    city: string;
    adminFullName: string;
    subscriptionStatus: SubscriptionStatus;
    capabilities: ClinicCapabilities;
  }>({
    name: '',
    contactPhone: '',
    contactEmail: '',
    city: '',
    adminFullName: '',
    subscriptionStatus: 'Trial',
    capabilities: {
      doctorConsultations: true,
      diagnosticTests: false,
      homeSampleCollection: false,
    },
  });

  const customerClinics = useMemo(
    () => platform.clinics.filter((c) => !c.isDemo),
    [platform.clinics]
  );

  const demoClinic = useMemo(
    () => platform.clinics.find((c) => c.isDemo),
    [platform.clinics]
  );

  const activeAccountsCount = useMemo(
    () => platform.clinics.filter((c) => c.isActive).length,
    [platform.clinics]
  );

  const onboardedCustomersCount = useMemo(
    () => customerClinics.filter((c) => c.onboardingCompleted).length,
    [customerClinics]
  );

  const filteredClinics = useMemo(() => {
    if (environmentFilter === 'Customer') {
      return platform.clinics.filter((c) => !c.isDemo);
    }
    if (environmentFilter === 'Demo') {
      return platform.clinics.filter((c) => c.isDemo);
    }
    return platform.clinics;
  }, [platform.clinics, environmentFilter]);

  const handleOpenWorkspace = (clinicId: string) => {
    switchClinic(clinicId);
    onEnterClinicWorkspace();
  };

  const handleProvisionBlankSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!blankForm.name.trim() || !blankForm.city.trim()) return;

    const normalizedCapabilities: ClinicCapabilities = {
      doctorConsultations: blankForm.capabilities.doctorConsultations,
      diagnosticTests: blankForm.capabilities.diagnosticTests,
      homeSampleCollection:
        blankForm.capabilities.diagnosticTests &&
        blankForm.capabilities.homeSampleCollection,
    };

    const created = createCustomerClinic({
      name: blankForm.name.trim(),
      clinicType: normalizedCapabilities.diagnosticTests
        ? 'Clinic with Diagnostic Centre'
        : 'Independent Clinic',
      contactPhone: blankForm.contactPhone.trim(),
      contactEmail: blankForm.contactEmail.trim(),
      address: `${blankForm.city.trim()} Main Centre`,
      city: blankForm.city.trim(),
      pincode: '',
      subscriptionStatus: blankForm.subscriptionStatus,
      capabilities: normalizedCapabilities,
      onboardingCompleted: false,
      adminUser: {
        fullName:
          blankForm.adminFullName.trim() || `${blankForm.name.trim()} Admin`,
        email: blankForm.contactEmail.trim(),
        phone: blankForm.contactPhone.trim(),
      },
      branches: [
        {
          tempId: 'primary',
          code: 'BR-01',
          name: `${blankForm.city.trim()} Main`,
          address: '',
          locality: blankForm.city.trim(),
          city: blankForm.city.trim(),
          pincode: '',
          phone: blankForm.contactPhone.trim(),
          offersDiagnosticServices: normalizedCapabilities.diagnosticTests,
          homeCollectionAvailable: normalizedCapabilities.homeSampleCollection,
          isPrimary: true,
          operatingHours: DEFAULT_CLINIC_HOURS.map((d) => ({ ...d })),
        },
      ],
    });

    setIsProvisionBlankOpen(false);
    setBlankForm({
      name: '',
      contactPhone: '',
      contactEmail: '',
      city: '',
      adminFullName: '',
      subscriptionStatus: 'Trial',
      capabilities: {
        doctorConsultations: true,
        diagnosticTests: false,
        homeSampleCollection: false,
      },
    });
    switchClinic(created.id);
  };

  const formatCapabilitySummary = (cap: ClinicCapabilities) => {
    const parts: string[] = [];
    if (cap.doctorConsultations) parts.push('Consultations');
    if (cap.diagnosticTests) parts.push('Diagnostics');
    if (cap.diagnosticTests && cap.homeSampleCollection) {
      parts.push('Home Collection');
    }
    return parts.length > 0 ? parts.join(' · ') : 'No services enabled';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-teal-700">
            SaaS Account & Provisioning Console
          </p>
          <h2 className="mt-1 font-display text-xl font-semibold text-slate-900">
            Platform Administration
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Manage customer clinic accounts, subscription plans, activation states, onboarding, and the isolated Demo Environment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={resetDemoEnvironment}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Demo Data</span>
          </button>
          <button
            type="button"
            onClick={() => setIsProvisionBlankOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Create Blank Account</span>
          </button>
          <button
            type="button"
            onClick={() => onStartOnboarding()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Onboard Customer Clinic</span>
          </button>
        </div>
      </div>

      {/* Platform / Tenant Separation Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-xs">
        <ShieldAlert
          className="h-4 w-4 mt-0.5 shrink-0 text-amber-700"
          aria-hidden="true"
        />
        <div className="space-y-1 text-slate-600 leading-relaxed">
          <p className="font-semibold text-slate-900">
            SaaS Control Plane Separation & Prototype Boundary
          </p>
          <p>
            Platform Administration manages customer accounts, subscription status, activation state, and onboarding only. It does not view or preload clinic operational records (patients, doctors, appointments, test catalogues, or bookings). Every customer account starts empty and is configured strictly by that clinic. Browser filtering is for prototype demonstration only; production SaaS requires server-side authentication, verified tenant claims (<span className="font-mono text-slate-800">clinicId</span>), and database row-level security.
          </p>
        </div>
      </div>

      {/* 4-Column Flat KPI Bar (Account-Level Metrics Only) */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">
            Customer Accounts
          </p>
          <p className="mt-2 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {customerClinics.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Zero preloaded operational records
          </p>
        </div>

        <div className="p-5 sm:border-t lg:border-t-0 border-slate-200">
          <p className="text-xs font-medium text-slate-500">Active Accounts</p>
          <p className="mt-2 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {activeAccountsCount}
            <span className="text-sm font-normal text-slate-400">
              {' '}
              / {platform.clinics.length}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Enabled across platform
          </p>
        </div>

        <div className="p-5 sm:border-t lg:border-t-0 border-slate-200">
          <p className="text-xs font-medium text-slate-500">
            Onboarding Completed
          </p>
          <p className="mt-2 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {onboardedCustomersCount}
            <span className="text-sm font-normal text-slate-400">
              {' '}
              / {customerClinics.length}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {customerClinics.length - onboardedCustomersCount} pending setup
          </p>
        </div>

        <div className="p-5 sm:border-t lg:border-t-0 border-slate-200">
          <p className="text-xs font-medium text-slate-500">
            Demo Environment
          </p>
          <p className="mt-2 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {demoClinic ? '1' : '0'}
          </p>
          <p className="mt-1 text-xs text-slate-500 truncate">
            {demoClinic ? demoClinic.name : 'Not seeded'}
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Building2 className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>
            Selected workspace:{' '}
            <span className="font-semibold text-slate-900">
              {platform.clinics.find((c) => c.id === platform.activeClinicId)
                ?.name ?? 'None'}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto">
          {(
            [
              { id: 'All', label: 'All Accounts' },
              { id: 'Customer', label: 'Customer Accounts' },
              { id: 'Demo', label: 'Demo Environment' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setEnvironmentFilter(opt.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                environmentFilter === opt.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Clinic Accounts Directory (Account Metadata Only — No Operational Record Counts) */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-5 py-3 font-medium">Clinic Account & ID</th>
                <th className="px-4 py-3 font-medium">Environment</th>
                <th className="px-4 py-3 font-medium">Subscribed Services</th>
                <th className="px-4 py-3 font-medium">Onboarding</th>
                <th className="px-4 py-3 font-medium">Subscription</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredClinics.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-8 text-center text-slate-500"
                  >
                    No customer clinic accounts yet. Use &ldquo;Onboard Customer Clinic&rdquo; to create a customer-configured account with zero preloaded data.
                  </td>
                </tr>
              ) : (
                filteredClinics.map((clinic) => {
                  const branchCount = platform.branches.filter(
                    (b) => b.clinicId === clinic.id
                  ).length;
                  const isSelected = clinic.id === platform.activeClinicId;

                  return (
                    <tr
                      key={clinic.id}
                      className={`hover:bg-slate-50/75 align-top ${
                        isSelected ? 'bg-teal-50/30' : ''
                      }`}
                    >
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">
                          {clinic.name}
                          {isSelected && (
                            <span className="ml-2 text-teal-700 font-medium">
                              (Selected)
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 font-mono text-slate-500">
                          {clinic.code} · {clinic.city}
                        </p>
                        <p className="mt-0.5 text-slate-400">
                          {clinic.contactPhone} · {clinic.contactEmail}
                        </p>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <StatusText
                          status={
                            clinic.isDemo
                              ? 'Demo Environment'
                              : 'Customer Account'
                          }
                        />
                        <p className="mt-1 font-mono tabular-nums text-slate-400">
                          Created {clinic.createdAt}
                        </p>
                      </td>

                      <td className="px-4 py-4">
                        <p className="font-medium text-slate-800">
                          {clinic.clinicType}
                        </p>
                        <p className="mt-0.5 text-slate-600">
                          {clinic.operatingMode === 'connected'
                            ? 'Connected Mode (External Software)'
                            : 'Standalone Mode'}
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          {formatCapabilitySummary(clinic.capabilities)}
                        </p>
                        <p className="mt-0.5 font-mono tabular-nums text-slate-400">
                          {branchCount}{' '}
                          {branchCount === 1 ? 'branch' : 'branches'}
                        </p>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <StatusText
                          status={
                            clinic.onboardingCompleted
                              ? 'Completed'
                              : 'Pending Setup'
                          }
                        />
                        {!clinic.isDemo && !clinic.onboardingCompleted && (
                          <div className="mt-1">
                            <button
                              type="button"
                              onClick={() => {
                                switchClinic(clinic.id);
                                onStartOnboarding(clinic.id);
                              }}
                              className="font-medium text-teal-700 hover:text-teal-900"
                            >
                              Resume Setup
                            </button>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <select
                          aria-label={`Subscription status for ${clinic.name}`}
                          value={clinic.subscriptionStatus}
                          onChange={(e) =>
                            setClinicSubscriptionStatus(
                              clinic.id,
                              e.target.value as SubscriptionStatus
                            )
                          }
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
                        >
                          <option value="Active">Active</option>
                          <option value="Trial">Trial</option>
                          <option value="Inactive">Inactive</option>
                        </select>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <StatusText
                          status={clinic.isActive ? 'Active' : 'Inactive'}
                        />
                      </td>

                      <td className="px-5 py-4 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() =>
                            setClinicActiveStatus(clinic.id, !clinic.isActive)
                          }
                          className={`font-medium ${
                            clinic.isActive
                              ? 'text-slate-600 hover:text-red-700'
                              : 'text-emerald-700 hover:text-emerald-900'
                          }`}
                        >
                          {clinic.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenWorkspace(clinic.id)}
                          className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-900"
                        >
                          <span>
                            {clinic.isDemo ? 'Launch Demo' : 'Open Workspace'}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Blank Customer Account Modal */}
      <Modal
        isOpen={isProvisionBlankOpen}
        onClose={() => setIsProvisionBlankOpen(false)}
        title="Provision Blank Customer Account"
        subtitle="Creates an empty customer tenant with zero preloaded doctors, patients, tests, or bookings. The clinic completes onboarding next."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleProvisionBlankSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Customer Clinic Name *
              </label>
              <input
                type="text"
                required
                value={blankForm.name}
                onChange={(e) =>
                  setBlankForm({ ...blankForm, name: e.target.value })
                }
                placeholder="Enter clinic name"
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
                value={blankForm.city}
                onChange={(e) =>
                  setBlankForm({ ...blankForm, city: e.target.value })
                }
                placeholder="e.g., Pune"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Subscription Plan
              </label>
              <select
                value={blankForm.subscriptionStatus}
                onChange={(e) =>
                  setBlankForm({
                    ...blankForm,
                    subscriptionStatus: e.target.value as SubscriptionStatus,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="Trial">Trial</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Primary Admin Name
              </label>
              <input
                type="text"
                value={blankForm.adminFullName}
                onChange={(e) =>
                  setBlankForm({ ...blankForm, adminFullName: e.target.value })
                }
                placeholder="Clinic administrator name"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Contact Phone *
              </label>
              <input
                type="text"
                required
                value={blankForm.contactPhone}
                onChange={(e) =>
                  setBlankForm({ ...blankForm, contactPhone: e.target.value })
                }
                placeholder="+91 98000 00000"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Contact Email *
              </label>
              <input
                type="email"
                required
                value={blankForm.contactEmail}
                onChange={(e) =>
                  setBlankForm({ ...blankForm, contactEmail: e.target.value })
                }
                placeholder="admin@clinic.example"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <p className="font-semibold text-slate-900">
                Subscribed Service Modules
              </p>
              <div className="flex flex-wrap gap-5">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blankForm.capabilities.doctorConsultations}
                    onChange={(e) =>
                      setBlankForm({
                        ...blankForm,
                        capabilities: {
                          ...blankForm.capabilities,
                          doctorConsultations: e.target.checked,
                        },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  <span className="text-slate-700">Doctor Consultations</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blankForm.capabilities.diagnosticTests}
                    onChange={(e) =>
                      setBlankForm({
                        ...blankForm,
                        capabilities: {
                          ...blankForm.capabilities,
                          diagnosticTests: e.target.checked,
                          homeSampleCollection: e.target.checked
                            ? blankForm.capabilities.homeSampleCollection
                            : false,
                        },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  <span className="text-slate-700">Diagnostic Services</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!blankForm.capabilities.diagnosticTests}
                    checked={
                      blankForm.capabilities.diagnosticTests &&
                      blankForm.capabilities.homeSampleCollection
                    }
                    onChange={(e) =>
                      setBlankForm({
                        ...blankForm,
                        capabilities: {
                          ...blankForm.capabilities,
                          homeSampleCollection: e.target.checked,
                        },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 disabled:opacity-50"
                  />
                  <span className="text-slate-700">Home Sample Collection</span>
                </label>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setIsProvisionBlankOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
            >
              Create Blank Account
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
