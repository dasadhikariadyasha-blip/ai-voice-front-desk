import { ClinicState, Patient } from '../../types/clinic';
import {
  AutomationRequest,
  ExecuteResult,
  InvestigateResult,
  NotificationDispatchPayload,
} from './types';

function resolvePreferredLanguage(
  state: ClinicState,
  requestedLang?: Patient['preferredLanguage']
): Patient['preferredLanguage'] {
  const supported = state.conversationConfig.supportedLanguages;
  if (requestedLang && supported.includes(requestedLang)) {
    return requestedLang;
  }
  if (supported.includes('English')) return 'English';
  return supported[0] ?? 'English';
}

export function buildNotificationPayload(params: {
  state: ClinicState;
  request: AutomationRequest;
  investigate: InvestigateResult;
  execute: ExecuteResult;
  truthfulMessage: string;
}): NotificationDispatchPayload | undefined {
  const { state, request, investigate, execute, truthfulMessage } = params;
  const recipientName =
    investigate.resolvedPatient?.fullName ??
    request.patient?.fullName?.trim() ??
    'Patient';
  const recipientPhone =
    investigate.resolvedPatient?.phone ??
    request.patient?.phone?.trim() ??
    state.profile.phone;

  const preferredLanguage = resolvePreferredLanguage(
    state,
    investigate.resolvedPatient?.preferredLanguage ??
      request.patient?.preferredLanguage
  );

  // Never generate a confirmation summary unless transaction succeeded OR a handover reference was created.
  const isActionVerified =
    execute.committed && execute.verificationPassed;
  if (!isActionVerified) {
    return undefined;
  }

  const subject = execute.resultingHandover
    ? `${state.conversationConfig.deskDisplayName} — Staff Callback Logged (${execute.resultingHandover.id})`
    : `${state.conversationConfig.deskDisplayName} — Confirmed (${execute.createdOrUpdatedCode ?? 'Ref'})`;

  return {
    prepared: state.conversationConfig.sendBookingSummary,
    sendBookingSummaryEnabled: state.conversationConfig.sendBookingSummary,
    deskDisplayName: state.conversationConfig.deskDisplayName,
    preferredLanguage,
    recipientName,
    recipientPhone,
    subject,
    messageBody: `${truthfulMessage} — ${state.profile.name} (${state.profile.phone})`,
    deliveryMode: 'simulated_summary_preview',
  };
}
