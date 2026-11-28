import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { validateSshHost } from "@getpaseo/protocol/ssh-transport";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { Button } from "@/components/ui/button";
import { Field, FormTextInput } from "@/components/ui/form-field";
import type { EditingTextInputHandle } from "@/components/ui/text-input";
import { SshAliasSuggestions } from "@/hosts/ssh-alias-suggestions";

export interface SshDestinationModalProps {
  visible: boolean;
  hostLabel: string;
  initialValue: string;
  submitLabel: string;
  onClose: () => void;
  /** Receives the trimmed destination, or "" to clear it. */
  onSubmit: (sshDestination: string) => Promise<void>;
}

export function SshDestinationModal({
  visible,
  hostLabel,
  initialValue,
  submitLabel,
  onClose,
  onSubmit,
}: SshDestinationModalProps) {
  const { t } = useTranslation();
  const inputRef = useRef<EditingTextInputHandle>(null);
  const [draft, setDraft] = useState(initialValue);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const header = useMemo<SheetHeader>(
    () => ({ title: t("settings.host.sshDestination.modalTitle") }),
    [t],
  );

  useEffect(() => {
    if (!visible) return;
    setDraft(initialValue);
    setError("");
    setIsSaving(false);
    inputRef.current?.replaceText(initialValue);
  }, [initialValue, visible]);

  const handleChange = useCallback((value: string) => {
    setDraft(value);
    setError("");
  }, []);
  const handlePick = useCallback((alias: string) => {
    inputRef.current?.replaceText(alias);
    setDraft(alias);
    setError("");
  }, []);
  const handleCancel = useCallback(() => {
    if (!isSaving) onClose();
  }, [isSaving, onClose]);
  const handleSubmit = useCallback(async () => {
    if (isSaving) return;
    const value = draft.trim();
    if (value) {
      try {
        validateSshHost(value);
      } catch {
        setError(t("settings.host.sshDestination.invalid"));
        return;
      }
    }
    try {
      setIsSaving(true);
      await onSubmit(value);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("common.errors.unableToSave"));
    } finally {
      setIsSaving(false);
    }
  }, [draft, isSaving, onClose, onSubmit, t]);
  const handleSubmitVoid = useCallback(() => void handleSubmit(), [handleSubmit]);

  return (
    <AdaptiveModalSheet
      header={header}
      visible={visible}
      onClose={handleCancel}
      testID="ssh-destination-modal"
    >
      <View style={styles.body}>
        <Text style={styles.helper}>
          {t("settings.host.sshDestination.setupHint", { host: hostLabel })}
        </Text>
        <Field label={t("settings.host.sshDestination.label")} error={error}>
          <FormTextInput
            ref={inputRef}
            testID="ssh-destination-input"
            accessibilityLabel={t("settings.host.sshDestination.label")}
            initialValue={initialValue}
            onChangeText={handleChange}
            placeholder={t("settings.host.sshDestination.placeholder")}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!isSaving}
            returnKeyType="done"
            onSubmitEditing={handleSubmitVoid}
          />
        </Field>
        <SshAliasSuggestions query={draft} onPick={handlePick} />
        <View style={styles.actions}>
          <Button
            style={styles.action}
            variant="secondary"
            onPress={handleCancel}
            disabled={isSaving}
          >
            {t("common.actions.cancel")}
          </Button>
          <Button
            style={styles.action}
            onPress={handleSubmitVoid}
            disabled={isSaving}
            testID="ssh-destination-submit"
          >
            {submitLabel}
          </Button>
        </View>
      </View>
    </AdaptiveModalSheet>
  );
}

const styles = StyleSheet.create((theme) => ({
  body: {
    gap: theme.spacing[3],
    paddingBottom: theme.spacing[2],
  },
  helper: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  actions: {
    flexDirection: "row",
    gap: theme.spacing[3],
    marginTop: theme.spacing[1],
  },
  action: {
    flex: 1,
  },
}));
