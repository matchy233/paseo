export {
  buildProviderSwitchHandoff,
  HANDOFF_TAIL_LIMIT,
  MAX_HANDOFF_CONTEXT_CHARS,
  prependHandoffAttachment,
  promptHasChatHistoryAttachment,
  renderProviderPromptText,
  type ProviderSwitchHandoffResult,
} from "./handoff-context.js";
// FORK(same-harness-native-resume)
export {
  applyNativeSessionTransfer,
  NATIVE_RESUME_HANDOFF,
  planNativeResume,
  resumedNatively,
  type AppliedNativeSessionTransfer,
  type NativeResumePlan,
} from "./native-resume.js";
