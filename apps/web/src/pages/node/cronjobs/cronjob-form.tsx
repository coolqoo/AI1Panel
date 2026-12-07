import { useState } from 'react';
import { t, type OpCronjob } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { DialogClose, SheetContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { CodeEditor } from '@/components/ops/code-editor';

interface FormState {
  name: string;
  spec: string;
  script: string;
  timeout: string;
  retainCopies: string;
}

type Errors = Partial<Record<keyof FormState, string>>;

function validate(f: FormState): Errors {
  const e: Errors = {};
  if (!f.name.trim()) e.name = t('common.required');
  const parts = f.spec.trim().split(/\s+/).filter(Boolean);
  if (!f.spec.trim()) e.spec = t('common.required');
  else if (parts.length < 5 || parts.length > 6 || f.spec.trim().length < 9) e.spec = t('cronjobs.specInvalid');
  if (!f.script.trim()) e.script = t('common.required');
  const timeout = Number(f.timeout);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 604_800) e.timeout = t('cronjobs.range', { min: 1, max: 604_800 });
  const keep = Number(f.retainCopies);
  if (!Number.isInteger(keep) || keep < 1 || keep > 1000) e.retainCopies = t('cronjobs.range', { min: 1, max: 1000 });
  return e;
}

/** Create / edit form for shell cronjobs. Render inside `<Dialog>`; remount (key) per open. */
export function CronjobFormSheet({ nodeId, job, onDone }: { nodeId: number; job: OpCronjob | null; onDone: () => void }) {
  const [form, setForm] = useState<FormState>(() => ({
    name: job?.name ?? '',
    spec: job?.spec ?? '0 3 * * *',
    script: job?.script ?? '',
    timeout: String(job?.timeout || 3600),
    retainCopies: String(job?.retainCopies || 7),
  }));
  const [touched, setTouched] = useState(false);
  const errors = touched ? validate(form) : {};
  const set = (k: keyof FormState) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = useAction(
    () =>
      nodeApi(nodeId, 'cronjobs/save', {
        ...(job ? { id: job.id } : {}),
        name: form.name.trim(),
        spec: form.spec.trim().replace(/\s+/g, ' '),
        script: form.script,
        timeout: Number(form.timeout),
        retainCopies: Number(form.retainCopies),
      }),
    { success: t('common.saved'), invalidate: [qk.node(nodeId, 'cronjobs')], onSuccess: onDone },
  );

  const submit = () => {
    setTouched(true);
    if (Object.keys(validate(form)).length === 0) save.mutate();
  };

  return (
    <SheetContent
      width="lg"
      title={job ? t('cronjobs.editTitle') : t('cronjobs.createTitle')}
      description={job?.name}
      footer={
        <>
          <DialogClose asChild>
            <Button>{t('common.cancel')}</Button>
          </DialogClose>
          <Button variant="primary" disabled={save.isPending} onClick={submit}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label={t('cronjobs.name')} htmlFor="cj-name" error={errors.name}>
          <Input id="cj-name" value={form.name} onChange={(e) => set('name')(e.target.value)} aria-invalid={!!errors.name} autoFocus maxLength={100} />
        </Field>
        <Field label={t('cronjobs.spec')} htmlFor="cj-spec" hint={t('cronjobs.specHint')} error={errors.spec}>
          <Input id="cj-spec" value={form.spec} onChange={(e) => set('spec')(e.target.value)} aria-invalid={!!errors.spec} className="font-mono" spellCheck={false} />
        </Field>
        <Field label={t('cronjobs.script')} error={errors.script}>
          <CodeEditor value={form.script} onChange={set('script')} language="shell" onSave={submit} className="h-[280px]" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('cronjobs.timeout')} htmlFor="cj-timeout" error={errors.timeout}>
            <Input
              id="cj-timeout"
              type="number"
              inputMode="numeric"
              min={1}
              className="tabular"
              value={form.timeout}
              onChange={(e) => set('timeout')(e.target.value)}
              aria-invalid={!!errors.timeout}
            />
          </Field>
          <Field label={t('cronjobs.retainCopies')} htmlFor="cj-keep" error={errors.retainCopies}>
            <Input
              id="cj-keep"
              type="number"
              inputMode="numeric"
              min={1}
              className="tabular"
              value={form.retainCopies}
              onChange={(e) => set('retainCopies')(e.target.value)}
              aria-invalid={!!errors.retainCopies}
            />
          </Field>
        </div>
        <button type="submit" hidden />
      </form>
    </SheetContent>
  );
}
