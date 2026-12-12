import { FormEvent, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { backendApi } from '@/integration/backendapi';
import { useAsync } from '@/hooks/useAsync';
import { Badge, Button, Card, Empty, ErrorNote, PageHeader, Spinner, Table, inputClass } from '@/components/ui';
import { formatDateTime, labelFor } from '@/lib/format';
import { AdminMaintenancePaymentView, MaintenanceCardTransaction } from '@/model/admin';

const formatCents = (cents: number | null | undefined) =>
  ((cents ?? 0) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

type Confirm = 'close' | 'revoke' | 'resend' | null;

function cardTone(status: string): 'good' | 'bad' | 'default' {
  if (status === 'ACTIVE') return 'good';
  if (status === 'FROZEN') return 'bad';
  return 'default';
}

function transactionLabel(t: MaintenanceCardTransaction): string {
  if (!t.approved) return `Declined: ${(t.declineReason ?? 'declined').replace(/_/g, ' ')}`;
  if (t.kind === 'REFUND') return 'Vendor refund';
  if (t.kind === 'AUTHORIZATION') return 'Pending charge';
  return 'Charge';
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="font-medium text-slate-900 dark:text-slate-50">{value}</span>
    </div>
  );
}

/**
 * Admin fallback for repair payments: look up a maintenance request, then revoke its coordination
 * links or close its card when the coordinator doesn't respond to a cancellation request.
 */
export function MaintenancePaymentsScreen() {
  const [params, setParams] = useSearchParams();
  const requestId = params.get('requestId') ?? '';
  const [input, setInput] = useState(requestId);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [override, setOverride] = useState<AdminMaintenancePaymentView | null>(null);

  const lookup = useAsync(
    () => (requestId ? backendApi.maintenancePayments(requestId) : Promise.resolve(null)),
    [requestId],
  );
  const view = override?.request.requestId === requestId ? override : lookup.data;

  function onLookup(e: FormEvent) {
    e.preventDefault();
    const id = input.trim();
    if (!id) return;
    setOverride(null);
    setNotice(null);
    setActionError(null);
    setConfirm(null);
    setParams({ requestId: id });
  }

  async function run(action: () => Promise<AdminMaintenancePaymentView>, message: string) {
    setBusy(true);
    setActionError(null);
    try {
      setOverride(await action());
      setNotice(message);
      setConfirm(null);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const payments = view?.payments;
  const card = payments?.card;
  const cardOpen = !!card && card.status !== 'CANCELLED';
  const activeLinks = view?.coordinationLinks.filter((l) => !l.revokedAt && l.expiresAt > Date.now()) ?? [];
  const transactions = payments?.transactions.filter((t) => t.kind !== 'AUTHORIZATION' || !t.approved || t.pending).slice().reverse() ?? [];

  return (
    <>
      <PageHeader
        title="Maintenance Payments"
        subtitle="Look up a maintenance request's repair card. Landlords can only request cancellation; close the card here when the coordinator doesn't respond, or revoke leaked coordination links."
      />
      <div className="space-y-6">
        <Card title="Maintenance request">
          <form className="flex flex-wrap gap-2" onSubmit={onLookup}>
            <div className="w-full sm:w-96">
              <input
                className={inputClass}
                placeholder="Maintenance request ID"
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={!input.trim()}>Look up</Button>
          </form>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            The ID is in the manager's request URL, the coordination emails, and the cancellation request email.
          </p>
        </Card>

        <ErrorNote message={lookup.error} />
        {requestId && lookup.loading && !view ? <Spinner /> : view && payments && (
          <>
            <Card
              title={view.request.issueTitle ?? view.request.requestId}
              actions={<Badge tone={cardOpen ? 'good' : 'default'}>{labelFor(payments.paymentStatus)}</Badge>}
            >
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="space-y-1">
                  <Row label="Request ID" value={view.request.requestId} />
                  <Row label="Request status" value={view.request.status ? labelFor(view.request.status) : '—'} />
                  <Row
                    label="Coordination requested"
                    value={view.request.coordinationRequested
                      ? `Yes${view.request.coordinationRequestedAt ? ` · ${formatDateTime(view.request.coordinationRequestedAt)}` : ''}`
                      : 'No'}
                  />
                  {payments.autoCloseAt && cardOpen && <Row label="Closes automatically" value={formatDateTime(payments.autoCloseAt)} />}
                </div>
                <div className="space-y-1">
                  <Row label="Approved for repair" value={formatCents(payments.approvedRepairCents)} />
                  <Row label="Charged to landlord (incl. fees)" value={formatCents(payments.chargedToLandlordCents)} />
                  <Row label="Spent on card" value={formatCents(payments.spentCents)} />
                  <Row label="Pending vendor charges" value={formatCents(payments.pendingCents)} />
                  <Row label="Refunded to landlord" value={formatCents(payments.refundedToLandlordCents)} />
                </div>
              </div>
            </Card>

            {payments.cancellationRequestedAt && cardOpen && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                <p className="font-semibold">Landlord requested cancellation {formatDateTime(payments.cancellationRequestedAt)}</p>
                {payments.cancellationReason && <p className="mt-1">"{payments.cancellationReason}"</p>}
                <p className="mt-1">
                  Waiting for the coordinator to close the card. If they don't respond, confirm with them or the vendor what is owed, then close it below.
                </p>
              </div>
            )}

            {notice && <p className="text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
            <ErrorNote message={actionError} />

            <div className="grid gap-6 lg:grid-cols-2">
              <Card title="Repair card" actions={card && <Badge tone={cardTone(card.status)}>{labelFor(card.status)}</Badge>}>
                {!card ? <Empty>No card issued yet.</Empty> : (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <Row label="Card" value={`•••• ${card.last4}${card.issuer === 'SIMULATED' ? ' (simulated)' : ''}`} />
                      <Row label="Limit" value={formatCents(card.limitCents)} />
                      <Row label="Remaining" value={formatCents(card.remainingCents)} />
                    </div>
                    {cardOpen && (confirm === 'close' ? (
                      <div className="space-y-2 rounded-lg border border-red-200 p-3 dark:border-red-500/30">
                        <p className="text-sm text-slate-700 dark:text-slate-200">
                          The card stops working now. Unused repair money is refunded to the landlord; {formatCents(payments.pendingCents)} held by pending vendor charges is refunded only once those charges settle or expire.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="danger" disabled={busy} onClick={() => run(() => backendApi.closeMaintenanceCard(view.request.requestId), 'Card closed. Unused repair money refunded to the landlord.')}>
                            {busy ? 'Closing…' : 'Close card & refund unused'}
                          </Button>
                          <Button variant="secondary" disabled={busy} onClick={() => setConfirm(null)}>Keep open</Button>
                        </div>
                      </div>
                    ) : (
                      <Button variant="secondary" onClick={() => { setActionError(null); setConfirm('close'); }}>Close card &amp; refund unused</Button>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Coordination links" actions={<Badge tone={activeLinks.length ? 'info' : 'default'}>{activeLinks.length} active</Badge>}>
                {!view.coordinationLinks.length ? <Empty>No links recorded.</Empty> : (
                  <Table head={<><th>Created</th><th>Expires</th><th>Status</th></>}>
                    {view.coordinationLinks.map((l) => (
                      <tr key={l.linkId}>
                        <td className="whitespace-nowrap">{formatDateTime(l.createdAt)}</td>
                        <td className="whitespace-nowrap">{formatDateTime(l.expiresAt)}</td>
                        <td>{l.revokedAt ? <Badge tone="bad">Revoked</Badge> : l.expiresAt <= Date.now() ? <Badge>Expired</Badge> : <Badge tone="good">Active</Badge>}</td>
                      </tr>
                    ))}
                  </Table>
                )}
                <div className="mt-3">
                  {confirm === 'revoke' ? (
                    <div className="space-y-2 rounded-lg border border-red-200 p-3 dark:border-red-500/30">
                      <p className="text-sm text-slate-700 dark:text-slate-200">
                        Every link for this request stops working, including card access and closing the card. The landlord can request coordination again or an admin can resend a new link.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="danger" disabled={busy} onClick={() => run(() => backendApi.revokeMaintenanceCoordinationLinks(view.request.requestId), 'Coordination links revoked.')}>
                          {busy ? 'Revoking…' : 'Revoke links'}
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => setConfirm(null)}>Cancel</Button>
                      </div>
                    </div>
                  ) : confirm === 'resend' ? (
                    <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                      <p className="text-sm text-slate-700 dark:text-slate-200">
                        Generates a fresh coordination link and emails it to the support queue without using a landlord call. Existing links remain valid.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button disabled={busy} onClick={() => run(() => backendApi.resendMaintenanceCoordinationLink(view.request.requestId), 'Coordination link resent to the support queue.')}>
                          {busy ? 'Sending…' : 'Resend link'}
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => setConfirm(null)}>Cancel</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => { setActionError(null); setConfirm('resend'); }}>Resend coordination link</Button>
                      <Button variant="secondary" onClick={() => { setActionError(null); setConfirm('revoke'); }}>Revoke coordination links</Button>
                    </div>
                  )}
                </div>
              </Card>
            </div>

            <Card title="Card activity">
              {!transactions.length ? <Empty>No card activity.</Empty> : (
                <Table head={<><th>When</th><th>Merchant</th><th>Type</th><th className="text-right">Amount</th></>}>
                  {transactions.map((t) => (
                    <tr key={t.transactionId}>
                      <td className="whitespace-nowrap">{formatDateTime(t.createdAt)}</td>
                      <td>{t.merchantName ?? '—'}</td>
                      <td>{transactionLabel(t)}</td>
                      <td className="text-right">{t.kind === 'REFUND' ? '−' : ''}{formatCents(t.amountCents)}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>

            <Card title="Activity log">
              {!payments.auditTrail.length ? <Empty>No activity.</Empty> : (
                <Table head={<><th>When</th><th>Action</th><th>By</th><th>Detail</th></>}>
                  {payments.auditTrail.slice().reverse().map((e) => (
                    <tr key={e.eventId}>
                      <td className="whitespace-nowrap">{formatDateTime(e.createdAt)}</td>
                      <td>{labelFor(e.action)}</td>
                      <td className="text-xs">{labelFor(e.actorType)}{e.ipAddress ? ` · ${e.ipAddress}` : ''}</td>
                      <td className="text-xs">{e.newValue ?? ''}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          </>
        )}
      </div>
    </>
  );
}
