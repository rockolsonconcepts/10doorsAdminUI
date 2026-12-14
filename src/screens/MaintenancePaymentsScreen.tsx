import { FormEvent, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { backendApi } from '@/integration/backendapi';
import { useAsync } from '@/hooks/useAsync';
import { Badge, Button, Card, Empty, ErrorNote, PageHeader, Spinner, Table, inputClass } from '@/components/ui';
import { formatDateTime, labelFor } from '@/lib/format';
import {
  AdminCoordinationRequestSummary,
  AdminMaintenancePaymentView,
  IssuingFinancialAccountStatus,
  MaintenanceCardTransaction,
} from '@/model/admin';

const formatCents = (cents: number | null | undefined) =>
  ((cents ?? 0) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

type Confirm = 'close' | 'revoke' | 'resend' | null;
type ListTab = 'open' | 'attention' | 'closed' | 'all';

function cardTone(status: string): 'good' | 'bad' | 'default' {
  if (status === 'ACTIVE') return 'good';
  if (status === 'FROZEN') return 'bad';
  return 'default';
}

function isClosedSummary(item: AdminCoordinationRequestSummary): boolean {
  const cardOpen = !!item.cardStatus && item.cardStatus !== 'CANCELLED';
  if (cardOpen || item.needsAttention) return false;
  return item.status === 'COMPLETED' || item.status === 'CANCELLED' || item.paymentStatus === 'CARD_CLOSED';
}

function formatProperty(address: string | null | undefined, unitLabel: string | null | undefined): string {
  if (!address && !unitLabel) return '—';
  if (address && unitLabel) return `${address} · Unit ${unitLabel}`;
  return address ?? `Unit ${unitLabel}`;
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

function IssuingFinancialAccountCard() {
  const statusQuery = useAsync(() => backendApi.issuingFinancialAccount(), []);
  const [override, setOverride] = useState<IssuingFinancialAccountStatus | null>(null);
  const [transferDollars, setTransferDollars] = useState('');
  const [confirmTransferCents, setConfirmTransferCents] = useState<number | null>(null);
  const [pendingAttempt, setPendingAttempt] = useState<{ amountCents: number; key: string } | null>(null);
  const [showTestCredit, setShowTestCredit] = useState(false);
  const [testCreditDollars, setTestCreditDollars] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const status = override ?? statusQuery.data;

  function parseDollarCents(raw: string): number | null {
    const trimmed = raw.trim().replace(/^\$\s*/, '');
    if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(trimmed)) return null;
    const cents = Math.round(Number(trimmed.replace(/,/g, '')) * 100);
    return Number.isFinite(cents) && cents > 0 ? cents : null;
  }

  async function onEnsure() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await backendApi.ensureIssuingFinancialAccount();
      setOverride(updated);
      setNotice(`Issuing Financial Account ready (${updated.financialAccountId}).`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function onRequestTransfer(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cents = parseDollarCents(transferDollars);
    if (!cents) {
      setError('Enter a valid USD amount greater than $0.00 (e.g., 500 or 250.00).');
      return;
    }
    if (status && cents > status.paymentsBalanceAvailableCents) {
      setError(`Amount exceeds available Stripe Payments balance (${formatCents(status.paymentsBalanceAvailableCents)}).`);
      return;
    }
    setConfirmTransferCents(cents);
    if (!pendingAttempt || pendingAttempt.amountCents !== cents) {
      setPendingAttempt({
        amountCents: cents,
        key: `admin-fa-transfer-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      });
    }
  }

  async function onConfirmTransfer() {
    if (!confirmTransferCents) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await backendApi.transferToIssuingFinancialAccount(
        confirmTransferCents,
        pendingAttempt?.key,
      );
      setOverride(result.status);
      setTransferDollars('');
      setConfirmTransferCents(null);
      setPendingAttempt(null);
      setNotice(`Transferred ${formatCents(result.amountCents)} to ${result.financialAccountId} (payout ${result.payoutId || result.payoutStatus}).`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onCreditTestFunds(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cents = parseDollarCents(testCreditDollars);
    if (!cents) {
      setError('Enter a valid USD test credit amount greater than $0.00 (e.g., 500 or 250.00).');
      return;
    }
    setBusy(true);
    try {
      const updated = await backendApi.creditIssuingTestFunds(cents);
      setOverride(updated);
      setTestCreditDollars('');
      setShowTestCredit(false);
      setNotice(`Added ${formatCents(cents)} in Stripe test funds to the Issuing Financial Account.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (statusQuery.loading && !status) {
    return (
      <Card>
        <div className="flex items-center justify-between text-sm text-slate-500 dark:text-slate-400">
          <span>Loading Issuing Financial Account…</span>
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
        </div>
      </Card>
    );
  }

  if (statusQuery.error && !status) {
    return <ErrorNote message={`Issuing Financial Account: ${statusQuery.error}`} />;
  }

  if (!status) return null;

  if (status.enabled === false || status.provider === 'disabled') {
    return (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div>
            <span className="font-medium text-slate-900 dark:text-slate-50">Issuing Financial Account</span>
            <span className="ml-2 text-slate-500 dark:text-slate-400">
              Maintenance card payments are disabled (<code className="text-xs">MAINTENANCE_PAYMENTS_ENABLED=false</code>).
              Coordination requests and quotes remain active.
            </span>
          </div>
          <Badge tone="default">Disabled</Badge>
        </div>
      </Card>
    );
  }

  if (status.provider !== 'stripe') {
    return (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div>
            <span className="font-medium text-slate-900 dark:text-slate-50">Issuing Financial Account</span>
            <span className="ml-2 text-slate-500 dark:text-slate-400">
              Maintenance payments are running in simulated mode.
            </span>
          </div>
          <Badge tone="warn">Simulated</Badge>
        </div>
      </Card>
    );
  }

  const canTransfer = status.configured && status.paymentsBalanceAvailableCents > 0;

  return (
    <Card>
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                Issuing Financial Account
              </h3>
              {status.testMode && <Badge tone="warn">Test mode</Badge>}
              {status.configured ? (
                <Badge tone="good">{status.accountStatus ? labelFor(status.accountStatus) : 'Configured'}</Badge>
              ) : (
                <Badge tone="warn">Not set up</Badge>
              )}
              {status.configured && status.source && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Source: {labelFor(status.source)}
                </span>
              )}
            </div>
            {status.financialAccountId ? (
              <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                {status.displayName ? `${status.displayName} · ` : ''}
                {status.financialAccountId}
              </p>
            ) : (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                No Stripe Financial Account is saved yet. Click Set up to discover an existing one or create one automatically.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!status.configured && (
              <Button variant="primary" disabled={busy} onClick={onEnsure}>
                {busy ? 'Setting up…' : 'Set up Financial Account'}
              </Button>
            )}
            {status.testMode && status.configured && (
              showTestCredit ? (
                <form className="flex flex-wrap items-center gap-2" onSubmit={onCreditTestFunds}>
                  <input
                    className={`${inputClass} w-32`}
                    type="text"
                    inputMode="decimal"
                    placeholder="Amount (USD)"
                    aria-label="Test funds amount in USD"
                    value={testCreditDollars}
                    onChange={(e) => setTestCreditDollars(e.target.value)}
                    disabled={busy}
                  />
                  <Button type="submit" variant="primary" disabled={busy}>
                    {busy ? 'Adding…' : 'Add'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setShowTestCredit(false);
                      setTestCreditDollars('');
                    }}
                  >
                    Cancel
                  </Button>
                </form>
              ) : (
                <Button variant="secondary" disabled={busy} onClick={() => setShowTestCredit(true)}>
                  Add test funds
                </Button>
              )
            )}
            <Button
              variant="secondary"
              disabled={busy || statusQuery.loading}
              onClick={() => {
                setOverride(null);
                statusQuery.reload();
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${statusQuery.loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>

        <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2 lg:grid-cols-3 dark:border-white/10">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Issuing float available</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-900 dark:text-slate-50">
              {formatCents(status.financialAccountAvailableCents)}
            </p>
            {(status.financialAccountInboundPendingCents > 0 || status.financialAccountOutboundPendingCents > 0) && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {status.financialAccountInboundPendingCents > 0
                  ? `${formatCents(status.financialAccountInboundPendingCents)} inbound pending`
                  : ''}
                {status.financialAccountInboundPendingCents > 0 && status.financialAccountOutboundPendingCents > 0
                  ? ' · '
                  : ''}
                {status.financialAccountOutboundPendingCents > 0
                  ? `${formatCents(status.financialAccountOutboundPendingCents)} outbound pending`
                  : ''}
              </p>
            )}
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Stripe Payments available</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-900 dark:text-slate-50">
              {formatCents(status.paymentsBalanceAvailableCents)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {formatCents(status.paymentsBalancePendingCents)} pending settlement
            </p>
          </div>

          <div className="sm:col-span-2 lg:col-span-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Transfer from Payments balance</p>
            {confirmTransferCents ? (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-700 dark:text-slate-200">
                  Move <strong>{formatCents(confirmTransferCents)}</strong> to Issuing?
                </span>
                <Button variant="primary" disabled={busy} onClick={onConfirmTransfer}>
                  {busy ? 'Transferring…' : 'Confirm'}
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setConfirmTransferCents(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <form className="mt-1 flex gap-2" onSubmit={onRequestTransfer}>
                <input
                  className={inputClass}
                  type="text"
                  inputMode="decimal"
                  placeholder="Amount (USD)"
                  aria-label="Transfer amount in USD"
                  value={transferDollars}
                  onChange={(e) => setTransferDollars(e.target.value)}
                  disabled={!canTransfer || busy}
                />
                <Button type="submit" variant="primary" className="shrink-0" disabled={!canTransfer || busy}>
                  Transfer
                </Button>
              </form>
            )}
          </div>
        </div>

        {notice && (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">
            {notice}
          </p>
        )}
        <ErrorNote message={error} />
      </div>
    </Card>
  );
}

/**
 * Admin console view for maintenance coordination & repair payments: lists all coordination
 * requests with attention items surfaced at the top, and opens a per-request detail view to
 * inspect the ledger, resend or revoke coordination links, or close the card.
 */
export function MaintenancePaymentsScreen() {
  const [params, setParams] = useSearchParams();
  const requestId = params.get('requestId') ?? '';
  const [tab, setTab] = useState<ListTab>('open');
  const [search, setSearch] = useState('');
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [override, setOverride] = useState<AdminMaintenancePaymentView | null>(null);

  const list = useAsync(
    () => (requestId ? Promise.resolve(null) : backendApi.coordinationRequests()),
    [requestId],
  );

  const lookup = useAsync(
    () => (requestId ? backendApi.maintenancePayments(requestId) : Promise.resolve(null)),
    [requestId],
  );
  const view = override?.request.requestId === requestId ? override : lookup.data;

  function openRequest(id: string) {
    const trimmed = id.trim();
    if (!trimmed) return;
    setOverride(null);
    setNotice(null);
    setActionError(null);
    setConfirm(null);
    setParams({ requestId: trimmed });
  }

  function backToList() {
    setOverride(null);
    setNotice(null);
    setActionError(null);
    setConfirm(null);
    setParams({});
  }

  function onDirectLookup(e: FormEvent) {
    e.preventDefault();
    if (!search.trim() || filteredItems.length > 0) return;
    openRequest(search);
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

  const allItems = list.data ?? [];
  const counts = useMemo(() => {
    let open = 0;
    let attention = 0;
    let closed = 0;
    for (const item of allItems) {
      if (item.needsAttention) attention++;
      if (isClosedSummary(item)) closed++;
      else open++;
    }
    return { open, attention, closed, all: allItems.length };
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (tab === 'attention' && !item.needsAttention) return false;
      if (tab === 'open' && isClosedSummary(item)) return false;
      if (tab === 'closed' && !isClosedSummary(item)) return false;
      if (!q) return true;
      return (
        item.requestId.toLowerCase().includes(q) ||
        (item.issueTitle ?? '').toLowerCase().includes(q) ||
        (item.propertyAddress ?? '').toLowerCase().includes(q) ||
        (item.landlordName ?? '').toLowerCase().includes(q)
      );
    });
  }, [allItems, tab, search]);

  if (!requestId) {
    const tabs: { key: ListTab; label: string; count: number }[] = [
      { key: 'open', label: 'Open', count: counts.open },
      { key: 'attention', label: 'Needs attention', count: counts.attention },
      { key: 'closed', label: 'Closed', count: counts.closed },
      { key: 'all', label: 'All', count: counts.all },
    ];

    return (
      <>
        <PageHeader
          title="Maintenance Coordination"
          subtitle="All maintenance coordination requests and repair cards. Requests needing attention are surfaced at the top."
          actions={
            <Button variant="secondary" onClick={list.reload} disabled={list.loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${list.loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          }
        />
        <div className="space-y-4">
          <IssuingFinancialAccountCard />

          <Card>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {tabs.map((t) => {
                  const active = tab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setTab(t.key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15'
                      }`}
                    >
                      {t.label}
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-xs ${
                          active
                            ? 'bg-white/20 text-white'
                            : t.key === 'attention' && t.count > 0
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300'
                        }`}
                      >
                        {t.count}
                      </span>
                    </button>
                  );
                })}
              </div>
              <form className="flex gap-2 sm:w-80" onSubmit={onDirectLookup}>
                <input
                  className={inputClass}
                  placeholder="Filter by title, address, landlord, or ID…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search.trim() && filteredItems.length === 0 && (
                  <Button type="submit" variant="secondary" className="shrink-0">Open ID</Button>
                )}
              </form>
            </div>
          </Card>

          <ErrorNote message={list.error} />
          <Card>
            {list.loading && !list.data ? (
              <Spinner />
            ) : !filteredItems.length ? (
              <Empty>
                {allItems.length === 0
                  ? 'No maintenance coordination requests yet.'
                  : 'No coordination requests match the current filter.'}
              </Empty>
            ) : (
              <Table
                head={
                  <>
                    <th>Request</th>
                    <th>Property &amp; Landlord</th>
                    <th>Status</th>
                    <th className="text-right">Approved / Spent</th>
                    <th>Links</th>
                    <th>Requested</th>
                  </>
                }
              >
                {filteredItems.map((item) => {
                  const cardOpen = !!item.cardStatus && item.cardStatus !== 'CANCELLED';
                  return (
                    <tr
                      key={item.requestId}
                      tabIndex={0}
                      role="link"
                      onClick={() => openRequest(item.requestId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openRequest(item.requestId);
                        }
                      }}
                      className="cursor-pointer transition hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 dark:hover:bg-white/5 dark:focus-visible:bg-white/5"
                    >
                      <td>
                        <div className="font-medium text-slate-900 dark:text-slate-50">
                          {item.issueTitle ?? item.requestId}
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                          {item.requestId}
                        </div>
                      </td>
                      <td>
                        <div className="text-slate-900 dark:text-slate-50">
                          {formatProperty(item.propertyAddress, item.unitLabel)}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {item.landlordName ?? '—'}
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          {item.cancellationRequestedAt && cardOpen && (
                            <Badge tone="warn">Cancellation requested</Badge>
                          )}
                          {item.cardStatus === 'FROZEN' && <Badge tone="bad">Card frozen</Badge>}
                          <Badge tone={cardOpen ? 'good' : 'default'}>
                            {labelFor(item.paymentStatus)}
                          </Badge>
                          {item.status && <Badge>{labelFor(item.status)}</Badge>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap text-right">
                        {item.approvedRepairCents > 0 ? (
                          <div>
                            <div className="font-medium text-slate-900 dark:text-slate-50">
                              {formatCents(item.approvedRepairCents)}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {formatCents(item.spentCents)} spent
                              {item.pendingCents > 0 ? ` · ${formatCents(item.pendingCents)} pending` : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap">
                        <Badge tone={item.activeLinkCount > 0 ? 'info' : 'default'}>
                          {item.activeLinkCount} active
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
                        {formatDateTime(item.coordinationRequestedAt ?? item.openTimestamp)}
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>
        </div>
      </>
    );
  }

  const payments = view?.payments;
  const card = payments?.card;
  const cardOpen = !!card && card.status !== 'CANCELLED';
  const activeLinks = view?.coordinationLinks.filter((l) => !l.revokedAt && l.expiresAt > Date.now()) ?? [];
  const transactions = payments?.transactions.filter((t) => t.kind !== 'AUTHORIZATION' || !t.approved || t.pending).slice().reverse() ?? [];

  return (
    <>
      <PageHeader
        title="Maintenance Coordination"
        subtitle="Inspect a maintenance request's repair card, resend or revoke coordination links, or close the card when the coordinator doesn't respond."
        actions={
          <Button variant="secondary" onClick={backToList}>
            <ArrowLeft className="h-3.5 w-3.5" />
            All coordination requests
          </Button>
        }
      />
      <div className="space-y-6">
        <ErrorNote message={lookup.error} />
        {lookup.loading && !view ? <Spinner /> : view && payments && (
          <>
            <Card
              title={view.request.issueTitle ?? view.request.requestId}
              actions={<Badge tone={cardOpen ? 'good' : 'default'}>{labelFor(payments.paymentStatus)}</Badge>}
            >
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="space-y-1">
                  <Row label="Request ID" value={view.request.requestId} />
                  <Row label="Property" value={formatProperty(view.request.propertyAddress, view.request.unitLabel)} />
                  <Row label="Landlord" value={view.request.landlordName ?? '—'} />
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
