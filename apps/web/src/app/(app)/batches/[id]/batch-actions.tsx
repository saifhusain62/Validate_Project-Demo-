'use client';
import { useActionState } from 'react';
import { FileArchive, Send, Upload } from 'lucide-react';
import { submitBatch, uploadBatchFile, uploadBatchZip } from '../../actions';
import { ActionForm } from '@/components/forms/action-form';
import { Card, FormMessage, SubmitButton } from '@/components/ui';

const fileCls = 'block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-brand-600 disabled:cursor-not-allowed disabled:opacity-50';
/** Choosing a file starts the upload at once — no second click needed. */
const autoSubmit = (e: React.ChangeEvent<HTMLInputElement>) => { if (e.currentTarget.files?.length) e.currentTarget.form?.requestSubmit(); };
const NeedsList = () => (
  <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Upload and validate the staff list in step 1 first.</p>
);

export function BatchActions({ batchId, hasRows }: { batchId: string; hasRows: boolean }) {
  const [submitState, submit] = useActionState(submitBatch.bind(null, batchId), null);
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card className="p-5">
        <h2 className="mb-1 flex items-center gap-2 font-semibold"><Upload className="h-4 w-4" />1. Upload staff list</h2>
        <p className="mb-3 text-sm text-slate-600">CSV or XLSX in the template format. Up to 10,000 rows. Uploading again replaces the draft.</p>
        <ActionForm action={uploadBatchFile.bind(null, batchId)}>
          <input name="file" type="file" accept=".csv,.xlsx" required onChange={autoSubmit} className={fileCls} />
          <SubmitButton className="mt-3 w-full">Validate file</SubmitButton>
        </ActionForm>
      </Card>
      <Card className="p-5">
        <h2 className="mb-1 flex items-center gap-2 font-semibold"><FileArchive className="h-4 w-4" />2. Scans (optional)</h2>
        <p className="mb-3 text-sm text-slate-600">ZIP of PDF/JPG/PNG files named by employee ID, e.g. <code>E-1001.jpg</code>. Otherwise employees upload by SMS link.</p>
        <ActionForm action={uploadBatchZip.bind(null, batchId)}>
          <input name="file" type="file" accept=".zip" required disabled={!hasRows} onChange={autoSubmit} className={fileCls} />
          <SubmitButton variant="outline" className="mt-3 w-full" disabled={!hasRows}>Attach scans</SubmitButton>
          {!hasRows && <NeedsList />}
        </ActionForm>
      </Card>
      <Card className="p-5">
        <h2 className="mb-1 flex items-center gap-2 font-semibold"><Send className="h-4 w-4" />3. Submit</h2>
        <p className="mb-3 text-sm text-slate-600">Locks the batch and starts the checks.</p>
        <form action={submit} onSubmit={(e) => { if (!confirm('Submit this batch? It cannot be edited afterwards.')) e.preventDefault(); }}>
          <label className="mb-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <input type="checkbox" name="consentOnFile" defaultChecked disabled={!hasRows} className="mt-0.5 h-4 w-4" />
            <span><span className="font-medium">We already hold every employee&apos;s signed consent</span>
              <span className="block text-xs text-slate-500">Scanned certificates are checked for fraud right away. Untick to ask each employee for consent by SMS first.</span></span>
          </label>
          <SubmitButton className="w-full" disabled={!hasRows}>Submit batch</SubmitButton>
          {!hasRows && <NeedsList />}
          <div className="mt-3"><FormMessage state={submitState} /></div>
        </form>
      </Card>
    </div>
  );
}
