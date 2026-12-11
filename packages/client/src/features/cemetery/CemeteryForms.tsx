import type { CemeteryBurial, CemeteryConcession } from "@hall/api-contract";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CalendarIcon } from "../../components/icons";
import { EntitySelect } from "../../components/search/EntitySelect";
import { type CalendarDay, calendarDay, DatePicker } from "../../components/ui/date-picker";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover";
import { useI18n } from "../../i18n/I18nProvider";
import { useContactsStore } from "../../stores/contactsStore";
import { useCouncilDecisionsStore } from "../../stores/councilDecisionsStore";

const durations = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "30", "50"];
const PERPETUAL = "perpetual";
const UNKNOWN = "unknown";

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** A day written « 10/05/1966 » or « 1966-05-10 », as a calendar day; null when the text is not a real day. */
export function readWrittenDay(written: string): CalendarDay | null {
  const trimmed = written.trim();
  const french = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const [year, month, day] = french
    ? [Number(french[3]), Number(french[2]), Number(french[1])]
    : iso
      ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
      : [0, 0, 0];
  if (!year) return null;
  const date = new Date(year, month - 1, day, 12);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return calendarDay(date);
}

const writtenDay = (day: CalendarDay | null) => (day ? day.split("-").reverse().join("/") : "");

// @implements-requirement HALL-FR-CEM-110
/** A date written by hand, an old register date included, or chosen in the calendar of Hall. */
export function CemeteryDateField({
  label,
  value,
  onChange,
  required = false,
  hint,
  testId,
}: {
  label: string;
  value: CalendarDay | null;
  onChange(day: CalendarDay | null): void;
  required?: boolean;
  hint?: string;
  testId: string;
}) {
  const { t } = useI18n();
  const [written, setWritten] = useState(writtenDay(value));
  const [open, setOpen] = useState(false);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setWritten(writtenDay(value)), [value]);
  const commit = (next: string) => {
    const day = readWrittenDay(next);
    setInvalid(next.trim() !== "" && day === null);
    onChange(day);
  };
  return (
    <Field
      label={label}
      hint={hint}
      error={invalid ? t("cemetery.dateInvalid") : undefined}
      action={
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="plain"
              size="icon"
              aria-label={t("cemetery.pickDate")}
              data-testid={`${testId}-calendar`}
            >
              <CalendarIcon aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="event-date-popover">
            <DatePicker
              value={value ?? calendarDay(new Date())}
              testId={`${testId}-picker`}
              onSelect={(day) => {
                setInvalid(false);
                onChange(day);
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      }
    >
      <Input
        value={written}
        aria-required={required || undefined}
        inputMode="numeric"
        placeholder={t("cemetery.datePlaceholder")}
        aria-invalid={invalid || undefined}
        onChange={(event) => {
          setWritten(event.target.value);
          if (readWrittenDay(event.target.value) !== null || event.target.value.trim() === "")
            commit(event.target.value);
        }}
        onBlur={(event) => commit(event.target.value)}
        data-testid={testId}
      />
    </Field>
  );
}

function CheckboxField({
  label,
  checked,
  onChange,
  testId,
}: {
  label: string;
  checked: boolean;
  onChange(checked: boolean): void;
  testId: string;
}) {
  return (
    <label className="checkbox-field">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        data-testid={testId}
      />
      <span>{label}</span>
    </label>
  );
}

function DialogActions({
  submitting,
  missing = [],
  onCancel,
  testId,
}: {
  submitting: boolean;
  /** The labels of the required fields left empty at the last attempt to save. */
  missing?: readonly string[];
  onCancel(): void;
  testId: string;
}) {
  const { t } = useI18n();
  return (
    <div className="dialog-actions">
      {missing.length > 0 ? (
        <p className="field-error" role="alert" data-testid={`${testId}-missing`}>
          {t("cemetery.missingFields", { fields: missing.join(", ") })}
        </p>
      ) : null}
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

type HolderMode = "contact" | "name" | "unknown";

// @implements-requirement HALL-FR-CEM-030
// @implements-requirement HALL-FR-CEM-040
// @implements-requirement HALL-FR-CEM-060
/**
 * The terms of a concession as the papers give them: a holder from the directory, a name alone or unknown; a date and
 * a duration when known. A renewal is dated by its act and starts at the previous expiry when it is known.
 */
export function CemeteryConcessionForm({
  initial,
  mode,
  previousExpiryKnown = true,
  submitting,
  onSubmit,
  onCancel,
  testId,
}: {
  initial: CemeteryConcession | null;
  mode: "grant" | "update" | "renew";
  previousExpiryKnown?: boolean;
  submitting: boolean;
  onSubmit(input: Record<string, unknown>): void;
  onCancel(): void;
  testId: string;
}) {
  const { t } = useI18n();
  const { contacts, load } = useContactsStore();
  const [holderMode, setHolderMode] = useState<HolderMode>(
    initial?.holderContactId ? "contact" : initial?.holderName ? "name" : mode === "grant" ? "contact" : "unknown",
  );
  const [holder, setHolder] = useState(initial?.holderContactId ?? "");
  const [kind, setKind] = useState<string>(initial?.kind ?? UNKNOWN);
  const [duration, setDuration] = useState(
    !initial
      ? "15"
      : initial.term === "perpetual"
        ? PERPETUAL
        : initial.term === "unknown"
          ? UNKNOWN
          : String(initial.durationYears ?? "15"),
  );
  const [grantedOn, setGrantedOn] = useState<CalendarDay | null>(
    mode === "renew" ? null : (initial?.grantedOn ?? null),
  );
  const [renewedOn, setRenewedOn] = useState<CalendarDay | null>(null);
  const [bequest, setBequest] = useState(initial?.maintainedByBequest ?? false);
  useEffect(() => {
    if (contacts.length === 0) void load();
  }, [contacts.length, load]);
  const [shownMissing, setShownMissing] = useState<readonly string[]>([]);
  const missing = [
    holderMode === "contact" && !holder ? t("cemetery.holderContact") : null,
    mode === "renew" && !renewedOn ? t("cemetery.renewedOn") : null,
    mode === "renew" && !previousExpiryKnown && !grantedOn ? t("cemetery.grantedOn") : null,
  ].filter((label): label is string => label !== null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setShownMissing(missing);
    if (missing.length > 0) return;
    const form = new FormData(event.currentTarget);
    const amount = text(form, "amountPaid").replace(",", ".");
    onSubmit({
      holderContactId: holderMode === "contact" && holder ? holder : null,
      holderName: holderMode === "name" ? text(form, "holderName") : "",
      kind: kind === UNKNOWN ? null : kind,
      beneficiaries: text(form, "beneficiaries"),
      term: duration === PERPETUAL ? "perpetual" : duration === UNKNOWN ? "unknown" : "fixed",
      durationYears: duration === PERPETUAL || duration === UNKNOWN ? null : Number(duration),
      amountPaid: amount || null,
      deedNumber: text(form, "deedNumber"),
      maintainedByBequest: bequest,
      grantedOn,
      ...(mode === "renew" ? { renewedOn } : {}),
    });
  };
  return (
    <form className="modal-form" onSubmit={submit} data-testid={testId}>
      {mode === "renew" ? (
        <FieldRow>
          <CemeteryDateField
            label={t("cemetery.renewedOn")}
            value={renewedOn}
            onChange={setRenewedOn}
            required
            hint={t("cemetery.renewHint")}
            testId={`${testId}-renewed-on`}
          />
          {previousExpiryKnown ? null : (
            <CemeteryDateField
              label={t("cemetery.grantedOn")}
              value={grantedOn}
              onChange={setGrantedOn}
              required
              testId={`${testId}-granted-on`}
            />
          )}
        </FieldRow>
      ) : null}
      <FieldRow>
        <Field label={t("cemetery.holder")}>
          <Select value={holderMode} onValueChange={(next) => setHolderMode(next as HolderMode)}>
            <SelectTrigger className="w-full" data-testid={`${testId}-holder-mode`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(["contact", "name", "unknown"] as const).map((entry) => (
                <SelectItem key={entry} value={entry} data-testid={`${testId}-holder-mode-${entry}`}>
                  {t(`cemetery.holderMode.${entry}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {holderMode === "contact" ? (
          <Field label={t("cemetery.holderContact")}>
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
        ) : holderMode === "name" ? (
          <Field label={t("cemetery.holderName")}>
            <Input
              name="holderName"
              required
              maxLength={200}
              defaultValue={initial?.holderName ?? ""}
              data-testid={`${testId}-holder-name`}
            />
          </Field>
        ) : null}
      </FieldRow>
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
              <SelectItem value={UNKNOWN}>{t("cemetery.unknown")}</SelectItem>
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
              <SelectItem value={PERPETUAL} data-testid={`${testId}-duration-perpetual`}>
                {t("cemetery.perpetual")}
              </SelectItem>
              {mode === "renew" ? null : (
                <SelectItem value={UNKNOWN} data-testid={`${testId}-duration-unknown`}>
                  {t("cemetery.unknown")}
                </SelectItem>
              )}
            </SelectContent>
          </Select>
        </Field>
      </FieldRow>
      {mode === "renew" ? null : (
        <CemeteryDateField
          label={t("cemetery.grantedOn")}
          value={grantedOn}
          onChange={setGrantedOn}
          testId={`${testId}-granted-on`}
        />
      )}
      <Field label={t("cemetery.beneficiaries")}>
        <Input name="beneficiaries" defaultValue={initial?.beneficiaries ?? ""} />
      </Field>
      <FieldRow>
        <Field label={t("cemetery.amountPaid")}>
          <Input
            name="amountPaid"
            inputMode="decimal"
            pattern="^\d{1,10}([.,]\d{1,2})?$"
            defaultValue={mode === "renew" ? "" : (initial?.amountPaid ?? "")}
            data-testid={`${testId}-amount`}
          />
        </Field>
        <Field label={t("cemetery.deedNumber")}>
          <Input name="deedNumber" maxLength={80} defaultValue={mode === "renew" ? "" : (initial?.deedNumber ?? "")} />
        </Field>
      </FieldRow>
      <CheckboxField
        label={t("cemetery.maintainedByBequest")}
        checked={bequest}
        onChange={setBequest}
        testId={`${testId}-bequest`}
      />
      <DialogActions
        submitting={submitting}
        missing={shownMissing.filter((label) => missing.includes(label))}
        onCancel={onCancel}
        testId={testId}
      />
    </form>
  );
}

// @implements-requirement HALL-FR-CEM-080
/** A deceased person known by the name alone or with the dates of the register. */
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
  const [dates, setDates] = useState({
    bornOn: initial?.bornOn ?? null,
    diedOn: initial?.diedOn ?? null,
    buriedOn: initial?.buriedOn ?? null,
    exhumedOn: initial?.exhumedOn ?? null,
  });
  const [diedForFrance, setDiedForFrance] = useState(initial?.diedForFrance ?? false);
  const notBefore = (later: string | null, earlier: string | null) => !later || !earlier || later >= earlier;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const ordered =
      notBefore(dates.diedOn, dates.bornOn) &&
      notBefore(dates.buriedOn, dates.diedOn) &&
      notBefore(dates.exhumedOn, dates.buriedOn);
    setInvalid(!ordered);
    if (!ordered) return;
    onSubmit({
      lastName: text(form, "lastName"),
      firstName: text(form, "firstName"),
      birthName: text(form, "birthName"),
      ...dates,
      diedForFrance,
      notes: text(form, "notes"),
    });
  };
  const date = (name: keyof typeof dates, label: string) => (
    <CemeteryDateField
      label={label}
      value={dates[name]}
      onChange={(day) => setDates((current) => ({ ...current, [name]: day }))}
      testId={`${testId}-${name.replace(/On$/, "").replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}-on`}
    />
  );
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
        {date("bornOn", t("cemetery.bornOn"))}
        {date("diedOn", t("cemetery.diedOn"))}
      </FieldRow>
      <FieldRow>
        {date("buriedOn", t("cemetery.buriedOn"))}
        {date("exhumedOn", t("cemetery.exhumedOn"))}
      </FieldRow>
      {invalid ? <p className="field-error">{t("cemetery.burialDatesInvalid")}</p> : null}
      <CheckboxField
        label={t("cemetery.diedForFrance")}
        checked={diedForFrance}
        onChange={setDiedForFrance}
        testId={`${testId}-died-for-france`}
      />
      <Field label={t("cemetery.notes")}>
        <Textarea name="notes" defaultValue={initial?.notes ?? ""} rows={2} />
      </Field>
      <DialogActions submitting={submitting} onCancel={onCancel} testId={testId} />
    </form>
  );
}

export type CemeteryStepDate = Readonly<{ name: string; label: string; required?: boolean; hint?: string }>;
export type CemeteryStepCheck = Readonly<{ name: string; label: string }>;

/**
 * One dated act: a relinquishment, a report, a posting and its certificate, an order, a cancellation with its reason,
 * or a council decision.
 */
export function CemeteryStepForm({
  dates = [],
  checks = [],
  hint,
  withReason = false,
  withDecision = false,
  submitting,
  onSubmit,
  onCancel,
  testId,
}: {
  dates?: readonly CemeteryStepDate[];
  checks?: readonly CemeteryStepCheck[];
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
  const [values, setValues] = useState<Record<string, CalendarDay | null>>({});
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (withDecision && councilDecisions.length === 0) void load();
  }, [withDecision, councilDecisions.length, load]);
  const [shownMissing, setShownMissing] = useState<readonly string[]>([]);
  const missing = [
    ...dates.filter((entry) => entry.required !== false && !values[entry.name]).map((entry) => entry.label),
    ...(withDecision && !decision ? [t("cemetery.councilDecision")] : []),
  ];
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setShownMissing(missing);
    if (missing.length > 0) return;
    const form = new FormData(event.currentTarget);
    onSubmit({
      ...Object.fromEntries(dates.map((entry) => [entry.name, values[entry.name] ?? null])),
      ...Object.fromEntries(checks.map((entry) => [entry.name, checked[entry.name] ?? false])),
      ...(withReason ? { reason: text(form, "reason") } : {}),
      ...(withDecision ? { councilDecisionId: decision } : {}),
    });
  };
  return (
    <form className="modal-form" onSubmit={submit} data-testid={testId}>
      {dates.map((entry, index) => (
        <CemeteryDateField
          key={entry.name}
          label={entry.label}
          value={values[entry.name] ?? null}
          onChange={(day) => setValues((current) => ({ ...current, [entry.name]: day }))}
          required={entry.required !== false}
          hint={entry.hint ?? (index === 0 ? hint : undefined)}
          testId={index === 0 ? `${testId}-date` : `${testId}-${entry.name}`}
        />
      ))}
      {withDecision ? (
        <Field label={t("cemetery.councilDecision")} hint={hint}>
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
      {checks.map((entry) => (
        <CheckboxField
          key={entry.name}
          label={entry.label}
          checked={checked[entry.name] ?? false}
          onChange={(next) => setChecked((current) => ({ ...current, [entry.name]: next }))}
          testId={`${testId}-${entry.name}`}
        />
      ))}
      {withReason ? (
        <Field label={t("cemetery.cancellationReason")}>
          <Textarea name="reason" required rows={2} data-testid={`${testId}-reason`} />
        </Field>
      ) : null}
      <DialogActions
        submitting={submitting}
        missing={shownMissing.filter((label) => missing.includes(label))}
        onCancel={onCancel}
        testId={testId}
      />
    </form>
  );
}
