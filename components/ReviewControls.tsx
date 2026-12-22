import { ActionFeedbackForm } from "@/components/ActionFeedbackForm";
import { ConceptStatusBadge } from "@/components/ConceptStatusBadge";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { StatusDisclosure } from "@/components/StatusDisclosure";
import type { FormFeedbackState } from "@/lib/form-feedback";
import type { Dictionary } from "@/lib/i18n/types";

export function ReviewDisclosure({ label, closeLabel, notice, action, markLabel, requirement }: {
  label: string;
  closeLabel: string;
  notice: string;
  action?: (state: FormFeedbackState, data: FormData) => Promise<FormFeedbackState>;
  markLabel: string;
  requirement?: string;
}) {
  return <StatusDisclosure label={label} closeLabel={closeLabel}
    badge={<ConceptStatusBadge status="USABLE" label={label} />}>
    <p>{notice}</p>
    {action ? (
      <ActionFeedbackForm action={action} className="mt-2">
        <button type="submit" className="secondary">{markLabel}</button>
      </ActionFeedbackForm>
    ) : requirement ? (
      <p className="concept-review-requirement mt-2">{requirement}</p>
    ) : null}
  </StatusDisclosure>;
}

export function StatusChangeFields({ labels, targets, help, confirmation }: {
  labels: Dictionary["conceptDetail"];
  targets: { value: string; label: string }[];
  help: string;
  confirmation: string;
}) {
  return <>
    <p>{help}</p>
    <label>
      <span>{labels.status}</span>
      <select name="status" defaultValue={targets[0].value} required>
        {targets.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <label>
      <span>{labels.statusChangeReason}</span>
      <textarea name="reason" maxLength={240} placeholder={labels.statusChangeReasonPlaceholder} required />
    </label>
    <ConfirmSubmitButton className="secondary" message={confirmation}>
      {labels.applyStatusChange}
    </ConfirmSubmitButton>
  </>;
}
