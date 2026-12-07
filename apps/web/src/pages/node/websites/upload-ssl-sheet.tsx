import { useEffect, useState, type FormEvent } from 'react';
import { t } from '@ai1panel/shared';
import { nodeApi } from '@/lib/api';
import { qk, useAction } from '@/lib/hooks';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, SheetContent } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Spinner } from '@/components/ops/primitives';

const EMPTY = { certificate: '', privateKey: '', description: '' };

export function UploadSslSheet({ nodeId, open, onOpenChange }: { nodeId: number; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [form, setForm] = useState(EMPTY);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(EMPTY);
      setTouched(false);
    }
  }, [open]);

  const upload = useAction(
    (body: typeof EMPTY) =>
      nodeApi(nodeId, 'websites/ssl/upload', {
        certificate: body.certificate.trim(),
        privateKey: body.privateKey.trim(),
        description: body.description.trim(),
      }),
    {
      success: t('websites.ssl.uploaded'),
      invalidate: [qk.node(nodeId, 'websites')],
      onSuccess: () => onOpenChange(false),
    },
  );

  const certMissing = !form.certificate.trim();
  const keyMissing = !form.privateKey.trim();

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (certMissing || keyMissing || upload.isPending) return;
    upload.mutate(form);
  };

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SheetContent
        width="lg"
        title={t('websites.ssl.uploadTitle')}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </DialogClose>
            <Button variant="primary" type="submit" form="ssl-upload-form" disabled={upload.isPending}>
              {upload.isPending && <Spinner className="text-accent-fg" />}
              {t('websites.ssl.upload')}
            </Button>
          </>
        }
      >
        <form id="ssl-upload-form" className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <Field label={t('websites.ssl.certificate')} htmlFor="ssl-cert" error={touched && certMissing ? t('common.required') : undefined}>
            <Textarea
              id="ssl-cert"
              value={form.certificate}
              onChange={set('certificate')}
              placeholder={t('websites.ssl.certificatePlaceholder')}
              aria-invalid={touched && certMissing}
              spellCheck={false}
              className="min-h-48 font-mono text-meta"
            />
          </Field>
          <Field label={t('websites.ssl.privateKey')} htmlFor="ssl-key" error={touched && keyMissing ? t('common.required') : undefined}>
            <Textarea
              id="ssl-key"
              value={form.privateKey}
              onChange={set('privateKey')}
              placeholder={t('websites.ssl.privateKeyPlaceholder')}
              aria-invalid={touched && keyMissing}
              spellCheck={false}
              className="min-h-40 font-mono text-meta"
            />
          </Field>
          <Field label={t('websites.ssl.description')} htmlFor="ssl-desc">
            <Input id="ssl-desc" value={form.description} onChange={set('description')} maxLength={200} placeholder={t('websites.ssl.descriptionPlaceholder')} />
          </Field>
        </form>
      </SheetContent>
    </Dialog>
  );
}
