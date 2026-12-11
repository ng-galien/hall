import type { CemeteryBurial, CemeteryConcession } from "@hall/api-contract";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EntitySelect } from "../../components/search/EntitySelect";
import { useI18n } from "../../i18n/I18nProvider";
import { useContactsStore } from "../../stores/contactsStore";
import { useCouncilDecisionsStore } from "../../stores/councilDecisionsStore";

const durations = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "30", "50"];
const PERPETUAL = "perpetual";

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const optionalDate = (form: FormData, name: string) => text(form, name) || null;

function DialogActions({ submitting, onCancel, testId }: { submitting: boolean; onCancel(): void; testId: string }) {
  const { t } = useI18n();
  return (
    <div className="dialog-actions">
      <Button variant="secondary" type="button" onClick={onCancel}>
        {t("common.cancel")}
      </Button>
      <Button
        variant="primary"
        type="submit"
        disabled={submitting}
        pending={submitting}
        data-testid={`${testId}-submit`}
      >
        {t("common.save")}
      </Button>
    </div>
  );
}

// @implements-requirement HALL-FR-CEM-030
// @implements-requirement HALL-FR-CEM-040
/** The terms of a concession; a renewal has no grant date, since it takes effect at the previous expiry. */
export function CemeteryConcessionForm({
  initial,
  withGrantDate,
  submitting,
  onSubmit,
  onCancel,
  testId,
}: {
  initial: CemeteryConcession | null;
  withGrantDate: boolean;
  submitting: boolean;
  onSubmit(input: Record<string, unknown>): void;
  onCancel(): void;
  testId: string;
}) {
  const { t } = useI18n();
  const { contacts, load } = useContactsStore();
  const [holder, setHolder] = useState(initial?.holderContactId ?? "");
  const [kind, setKind] = useState<string>(initial?.kind ?? "family");
  const [duration, setDuration] = useState(initial ? String(initial.durationYears ?? PERPETUAL) : "15");
  useEffect(() => {
    if (contacts.length === 0) void load();
  }, [contacts.length, load]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = text(form, "amountPaid").replace(",", ".");
    onSubmit({
      holderContactId: holder,
      kind,
      beneficiaries: text(form, "beneficiaries"),
      durationYears: duration === PERPETUAL ? null : Number(duration),
      amountPaid: amount || null,
      deedNumber: text(form, "deedNumber"),
      ...(withGrantDate ? { grantedOn: text(form, "grantedOn") } : {}),
    });
  };
  return (
    <form className="modal-form" onSubmit={submit} data-testid={testId}>
      <Field label={t("cemetery.holder")}>
        <EntitySelect
          type="contact"
          value={holder}
          onValueChange={setHolder}
          placeholder={t("cemetery.holderPick")}
          testId={`${testId}-holder`}
          options={contacts
            .filter((contact) => !contact.archivedAt || contact.id === holder)
            .map((contact) => ({ value: contact.id, label: `${contact.firstName} ${contact.lastName}`.trim() }))}
        />
      </Field>
      <FieldRow>
        <Field label={t("cemetery.concessionKind")}>
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger className="w-full" data-testid={`${testId}-kind`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(["individual", "collective", "family"] as const).map((entry) => (
                <SelectItem key={entry} value={entry}>
                  {t(`cemetery.concessionKind.${entry}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t("cemetery.duration")}>
          <Select value={duration} onValueChange={setDuration}>
            <SelectTrigger className="w-full" data-testid={`${testId}-duration`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {durations.map((years) => (
                <SelectItem key={years} value={years} data-testid={`${testId}-duration-${years}`}>
                  {t("cemetery.durationYears", { years })}
                </SelectItem>
              ))}
              <SelectItem value={PERPETUAL}>{t("cemetery.perpetual")}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </FieldRow>
      <Field label={t("cemetery.beneficiaries")}>
        <Input name="beneficiaries" defaultValue={initial?.beneficiaries ?? ""} />
      </Field>
      <FieldRow>
        {withGrantDate ? (
          <Field label={t("cemetery.grantedOn")}>
            <Input
              name="grantedOn"
              type="date"
              required
              defaultValue={initial?.grantedOn ?? ""}
              data-testid={`${testId}-granted-on`}
            />
          </Field>
        ) : null}
        <Field label={t("cemetery.amountPaid")}>
          <Input
            name="amountPaid"
            inputMode="decimal"
            pattern="^\d{1,10}([.,]\d{1,2})?$"
            defaultValue={initial?.amountPaid ?? ""}
            data-testid={`${testId}-amount`}
          />
        </Field>
        <Field label={t("cemetery.deedNumber")}>
          <Input name="deedNumber" maxLength={80} defaultValue={initial?.deedNumber ?? ""} />
        </Field>
      </FieldRow>
      <DialogActions submitting={submitting || !holder} onCancel={onCancel} testId={testId} />
    </form>
  );
}

// @implements-requirement HALL-FR-CEM-080
export function CemeteryBurialForm({
  initial,
  submitting,
  onSubmit,
  onCancel,
  testId,
}: {
  initial: CemeteryBurial | null;
  submitting: boolean;
  onSubmit(input: Record<string, unknown>): void;
  onCancel(): void;
  testId: string;
}) {
  const { t } = useI18n();
  const [invalid, setInvalid] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      lastName: text(form, "lastName"),
      firstName: text(form, "firstName"),
      birthName: text(form, "birthName"),
      bornOn: optionalDate(form, "bornOn"),
      diedOn: text(form, "diedOn"),
      buriedOn: text(form, "buriedOn"),
      exhumedOn: optionalDate(form, "exhumedOn"),
      notes: text(form, "notes"),
    };
    const ordered =
      (!input.bornOn || input.bornOn <= input.diedOn) &&
      input.buriedOn >= input.diedOn &&
      (!input.exhumedOn || input.exhumedOn >= input.buriedOn);
    setInvalid(!ordered);
    if (ordered) onSubmit(input);
  };
  return (
    <form className="modal-form" onSubmit={submit} data-testid={testId}>
      <FieldRow>
        <Field label={t("cemetery.lastName")}>
          <Input name="lastName" required defaultValue={initial?.lastName ?? ""} data-testid={`${testId}-last-name`} />
        </Field>
        <Field label={t("cemetery.firstName")}>
          <Input name="firstName" defaultValue={initial?.firstName ?? ""} data-testid={`${testId}-first-name`} />
        </Field>
      </FieldRow>
      <Field label={t("cemetery.birthName")}>
        <Input name="birthName" defaultValue={initial?.birthName ?? ""} />
      </Field>
      <FieldRow>
        <Field label={t("cemetery.bornOn")}>
          <Input name="bornOn" type="date" defaultValue={initial?.bornOn ?? ""} data-testid={`${testId}-born-on`} />
        </Field>
        <Field label={t("cemetery.diedOn")}>
          <Input
            name="diedOn"
            type="date"
            required
            defaultValue={initial?.diedOn ?? ""}
            data-testid={`${testId}-died-on`}
          />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label={t("cemetery.buriedOn")} error={invalid ? t("cemetery.burialDatesInvalid") : undefined}>
          <Input
            name="buriedOn"
            type="date"
            required
            defaultValue={initial?.buriedOn ?? ""}
            data-testid={`${testId}-buried-on`}
          />
        </Field>
        <Field label={t("cemetery.exhumedOn")}>
          <Input name="exhumedOn" type="date" defaultValue={initial?.exhumedOn ?? ""} />
        </Field>
      </FieldRow>
      <Field label={t("cemetery.notes")}>
        <Textarea name="notes" defaultValue={initial?.notes ?? ""} rows={2} />
      </Field>
      <DialogActions submitting={submitting} onCancel={onCancel} testId={testId} />
    </form>
  );
}

/** One dated step: a relinquishment, a report, an order or a cancellation with its reason, or a council decision. */
export function CemeteryStepForm({
  dateName,
  dateLabel,
  hint,
  withReason = false,
  withDecision = false,
  submitting,
  onSubmit,
  onCancel,
  testId,
}: {
  dateName: string | null;
  dateLabel?: string;
  hint?: string;
  withReason?: boolean;
  withDecision?: boolean;
  submitting: boolean;
  onSubmit(input: Record<string, unknown>): void;
  onCancel(): void;
  testId: string;
}) {
  const { t, formatDate } = useI18n();
  const { councilDecisions, load } = useCouncilDecisionsStore();
  const [decision, setDecision] = useState("");
  useEffect(() => {
    if (withDecision && councilDecisions.length === 0) void load();
  }, [withDecision, councilDecisions.length, load]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSubmit({
      ...(dateName ? { [dateName]: text(form, dateName) } : {}),
      ...(withReason ? { reason: text(form, "reason") } : {}),
      ...(withDecision ? { councilDecisionId: decision } : {}),
    });
  };
  return (
    <form className="modal-form" onSubmit={submit} data-testid={testId}>
      {hint ? <p className="modal-hint">{hint}</p> : null}
      {dateName ? (
        <Field label={dateLabel ?? t("cemetery.date")}>
          <Input name={dateName} type="date" required data-testid={`${testId}-date`} />
        </Field>
      ) : null}
      {withDecision ? (
        <Field label={t("cemetery.councilDecision")}>
          <EntitySelect
            type="decision"
            value={decision}
            onValueChange={setDecision}
            testId={`${testId}-decision`}
            options={councilDecisions.map((entry) => ({
              value: entry.id,
              label: [entry.number, entry.title, entry.documentDate ? formatDate(entry.documentDate) : null]
                .filter(Boolean)
                .join(" · "),
            }))}
          />
        </Field>
      ) : null}
      {withReason ? (
        <Field label={t("cemetery.cancellationReason")}>
          <Textarea name="reason" required rows={2} data-testid={`${testId}-reason`} />
        </Field>
      ) : null}
      <DialogActions submitting={submitting || (withDecision && !decision)} onCancel={onCancel} testId={testId} />
    </form>
  );
}
