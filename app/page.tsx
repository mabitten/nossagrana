'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Plus,
  Trash2,
  Share2,
  Check,
  Receipt,
  CalendarRange,
  Users,
  RefreshCw,
  UserPlus,
  Copy,
  Wallet,
  CreditCard,
  Landmark,
  CheckCircle2,
  Pencil,
  X,
  ListOrdered,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

interface Group {
  id: string;
  name: string;
  invite_code: string;
}

interface GroupMember {
  id: string;
  group_id: string;
  display_name: string;
  role: string;
  color_idx: number | null;
}

interface Account {
  id: string;
  group_id: string;
  member_id: string;
  name: string;
}

interface AccountEntry {
  id: string;
  group_id: string;
  account_id: string;
  month_key: string;
  description: string;
  amount: number | string;
  created_at?: string;
}

interface CreditCardItem {
  id: string;
  group_id: string;
  member_id: string;
  name: string;
  closing_day: number;
  due_day: number;
}

interface Expense {
  id: string;
  group_id: string;
  category: string;
  description: string;
  amount: number | string;
  paid_by: string;
  spent_at?: string | null;
  month_key?: string | null;
  installment_label?: string | null;
  installment_group?: string | null;
  payment_method?: 'account' | 'credit_card' | string | null;
  account_id?: string | null;
  credit_card_id?: string | null;
  is_paid?: boolean | null;
  is_invoice_payment?: boolean | null;
  created_at?: string;
}

interface StatementItem {
  id: string;
  kind: 'entry' | 'expense';
  description: string;
  amount: number;
  meta: string;
  memberName: string;
  sourceLabel: string;
  isCard?: boolean;
  isPaid?: boolean;
  installmentLabel?: string | null;
  createdAt: string;
  rawExpense?: Expense;
}

type Tab = 'lancar' | 'extrato' | 'futuro' | 'grupo';
type PaymentMethod = 'account' | 'credit_card';
type StatementFilter = 'all' | 'entry' | 'expense';

const ACCENT_CHIPS = ['#FFEB3B', '#2196F3', '#FF5252', '#FFFFFF'];
const DEFAULT_CATEGORIES = ['Mercado', 'Casa', 'Comida', 'Transporte', 'Lazer', 'Outros'];

const formatCommaDot = (v: number | string | null | undefined): string => {
  const num = Number(v) || 0;
  const [intPart, decPart] = Math.abs(num).toFixed(2).split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${num < 0 ? '-' : ''}${withCommas}.${decPart}`;
};

const formatCurrency = (v: number | string | null | undefined): string => `R$ ${formatCommaDot(v)}`;

const maskCommaDotInput = (raw: string): string => {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const firstDot = cleaned.indexOf('.');
  const intRaw = (firstDot === -1 ? cleaned : cleaned.slice(0, firstDot)).replace(/^0+(?=\d)/, '');
  const decRaw = firstDot === -1 ? '' : cleaned.slice(firstDot + 1).replace(/\./g, '').slice(0, 2);
  const formattedInt = intRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (firstDot === -1) return formattedInt;
  return `${formattedInt || '0'}.${decRaw}`;
};

const parseCommaDot = (masked: string): number => {
  const parsed = parseFloat(masked.replace(/,/g, ''));
  return Number.isNaN(parsed) ? 0 : parsed;
};

const addMonthsKey = (ym: string, offset: number): string => {
  const [yStr, mStr] = ym.split('-');
  const base = new Date(Number(yStr), Number(mStr) - 1 + offset, 1);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}`;
};

const formatMonthLabel = (ym: string): string => {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  return `${names[Math.max(0, Number(m) - 1)]}/${y}`;
};

const getErrorMessage = (err: unknown): string =>
  err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
    ? err.message
    : 'Falha ao salvar';

export default function App() {
  const [tab, setTab] = useState<Tab>('lancar');
  const [groups, setGroups] = useState<Group[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string>('');
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountEntries, setAccountEntries] = useState<AccountEntry[]>([]);
  const [cards, setCards] = useState<CreditCardItem[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);

  const [currentMonth, setCurrentMonth] = useState<string>('');
  const [todayDate, setTodayDate] = useState<string>('');
  const [currentUser, setCurrentUser] = useState<string>('');

  // Form lançamento de gasto
  const [desc, setDesc] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [paidBy, setPaidBy] = useState<string>('');
  const [category, setCategory] = useState<string>('Mercado');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('account');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [selectedCardId, setSelectedCardId] = useState<string>('');
  const [installments, setInstallments] = useState<number>(1);

  // Filtros do extrato
  const [filterMember, setFilterMember] = useState<string>('all');
  const [statementFilter, setStatementFilter] = useState<StatementFilter>('all');

  // Entradas de saldo por conta (Aba Contas)
  const [entryAmountDrafts, setEntryAmountDrafts] = useState<Record<string, string>>({});
  const [entryDescDrafts, setEntryDescDrafts] = useState<Record<string, string>>({});
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editingEntryAmount, setEditingEntryAmount] = useState<string>('');
  const [editingEntryDesc, setEditingEntryDesc] = useState<string>('');

  const [payCardAccountMap, setPayCardAccountMap] = useState<Record<string, string>>({});

  // Membros, contas, cartões & grupos (Aba Grupo)
  const [newMemberName, setNewMemberName] = useState<string>('');
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editingMemberName, setEditingMemberName] = useState<string>('');

  const [newAccMemberId, setNewAccMemberId] = useState<string>('');
  const [newAccName, setNewAccName] = useState<string>('');

  const [newCardMemberId, setNewCardMemberId] = useState<string>('');
  const [newCardName, setNewCardName] = useState<string>('');
  const [newCardClosing, setNewCardClosing] = useState<number>(25);
  const [newCardDue, setNewCardDue] = useState<number>(5);

  const [newGroupName, setNewGroupName] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  useEffect(() => {
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const iso = `${ym}-${String(now.getDate()).padStart(2, '0')}`;
    setCurrentMonth(ym);
    setTodayDate(iso);
  }, []);

  const loadGroup = useCallback(async (groupId: string) => {
    if (!groupId) return;

    const [memRes, accRes, entRes, cardRes, expRes] = await Promise.all([
      supabase.from('group_members').select('*').eq('group_id', groupId).returns<GroupMember[]>(),
      supabase
        .from('accounts')
        .select('*')
        .eq('group_id', groupId)
        .order('created_at', { ascending: true })
        .returns<Account[]>(),
      supabase
        .from('account_entries')
        .select('*')
        .eq('group_id', groupId)
        .order('created_at', { ascending: false })
        .returns<AccountEntry[]>(),
      supabase
        .from('credit_cards')
        .select('*')
        .eq('group_id', groupId)
        .order('created_at', { ascending: true })
        .returns<CreditCardItem[]>(),
      supabase
        .from('expenses')
        .select('*')
        .eq('group_id', groupId)
        .order('created_at', { ascending: false })
        .returns<Expense[]>(),
    ]);

    const mems = memRes.data ?? [];
    const accs = accRes.data ?? [];
    const crds = cardRes.data ?? [];

    setMembers(mems);
    setAccounts(accs);
    setAccountEntries(entRes.data ?? []);
    setCards(crds);
    setExpenses(expRes.data ?? []);

    if (accs.length > 0) {
      setSelectedAccountId((prev) => (accs.some((a) => a.id === prev) ? prev : accs[0].id));
    } else {
      setSelectedAccountId('');
    }

    if (crds.length > 0) {
      setSelectedCardId((prev) => (crds.some((c) => c.id === prev) ? prev : crds[0].id));
    } else {
      setSelectedCardId('');
    }

    if (mems.length > 0) {
      setCurrentUser((prev) => (mems.some((m) => m.display_name === prev) ? prev : mems[0].display_name));
      setPaidBy((prev) => (mems.some((m) => m.display_name === prev) ? prev : mems[0].display_name));
      setNewAccMemberId((prev) => (mems.some((m) => m.id === prev) ? prev : mems[0].id));
      setNewCardMemberId((prev) => (mems.some((m) => m.id === prev) ? prev : mems[0].id));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const init = async () => {
      setLoading(true);
      const params = new URLSearchParams(window.location.search);
      const invite = params.get('grupo')?.trim().toLowerCase();

      if (invite) {
        const { data: invited } = await supabase
          .from('groups')
          .select('*')
          .eq('invite_code', invite)
          .maybeSingle<Group>();
        if (invited && alive) {
          window.localStorage.setItem('ng_group', invited.id);
        }
      }

      const { data: list } = await supabase
        .from('groups')
        .select('*')
        .order('created_at', { ascending: true })
        .returns<Group[]>();

      let all = list ?? [];
      if (all.length === 0) {
        const { data: created } = await supabase
          .from('groups')
          .insert([{ name: 'Nossa Casa' }])
          .select()
          .single<Group>();

        if (created) {
          const { data: createdMems } = await supabase
            .from('group_members')
            .insert([
              { group_id: created.id, display_name: 'Você', role: 'Admin', color_idx: 0 },
              { group_id: created.id, display_name: 'Parceiro(a)', role: 'Membro', color_idx: 1 },
            ])
            .select()
            .returns<GroupMember[]>();

          if (createdMems && createdMems.length > 0) {
            await supabase.from('accounts').insert(
              createdMems.map((m) => ({
                group_id: created.id,
                member_id: m.id,
                name: `Conta ${m.display_name}`,
              }))
            );
          }
          all = [created];
        }
      }

      if (!alive) return;
      setGroups(all);

      const saved = window.localStorage.getItem('ng_group');
      const target = all.find((g) => g.id === saved) ?? all[0];
      if (target) {
        setActiveGroupId(target.id);
        await loadGroup(target.id);
      }
      if (alive) setLoading(false);
    };
    void init();
    return () => {
      alive = false;
    };
  }, [loadGroup]);

  useEffect(() => {
    if (!activeGroupId) return;
    const ch = supabase
      .channel(`ng-${activeGroupId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expenses', filter: `group_id=eq.${activeGroupId}` },
        () => {
          void loadGroup(activeGroupId);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'account_entries', filter: `group_id=eq.${activeGroupId}` },
        () => {
          void loadGroup(activeGroupId);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_members', filter: `group_id=eq.${activeGroupId}` },
        () => {
          void loadGroup(activeGroupId);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'accounts', filter: `group_id=eq.${activeGroupId}` },
        () => {
          void loadGroup(activeGroupId);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'credit_cards', filter: `group_id=eq.${activeGroupId}` },
        () => {
          void loadGroup(activeGroupId);
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [activeGroupId, loadGroup]);

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) ?? { id: '', name: 'Grupo', invite_code: '' },
    [groups, activeGroupId]
  );

  const getMemberName = useCallback(
    (memberId: string): string => members.find((m) => m.id === memberId)?.display_name ?? '',
    [members]
  );

  const getAccountMemberName = useCallback(
    (accountId: string): string => {
      const acc = accounts.find((a) => a.id === accountId);
      return acc ? getMemberName(acc.member_id) : '';
    },
    [accounts, getMemberName]
  );

  const getSourceLabel = useCallback(
    (item: Expense): string => {
      if (item.payment_method === 'credit_card') {
        const c = cards.find((card) => card.id === item.credit_card_id);
        return c ? `Cartão ${c.name}` : 'Cartão';
      }
      const a = accounts.find((acc) => acc.id === item.account_id);
      return a ? a.name : 'Conta';
    },
    [accounts, cards]
  );

  const getAccountTotalForMonth = useCallback(
    (accountId: string, ym: string): number =>
      accountEntries
        .filter((e) => e.account_id === accountId && e.month_key === ym)
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [accountEntries]
  );

  // Receita do mês (soma das entradas em conta)
  const monthIncomeTotal = useMemo(() => {
    if (!currentMonth) return 0;
    return accountEntries
      .filter((e) => e.month_key === currentMonth)
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  }, [accountEntries, currentMonth]);

  // Saídas diretas da conta no mês (inclui faturas quitadas)
  const monthAccountSpent = useMemo(
    () =>
      expenses
        .filter(
          (e) =>
            (e.month_key || (e.spent_at || e.created_at || '').slice(0, 7)) === currentMonth &&
            (e.payment_method ?? 'account') === 'account'
        )
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [expenses, currentMonth]
  );

  // Faturas de cartão ainda em aberto no mês
  const monthOpenCardInvoice = useMemo(
    () =>
      expenses
        .filter(
          (e) =>
            (e.month_key || (e.spent_at || e.created_at || '').slice(0, 7)) === currentMonth &&
            e.payment_method === 'credit_card' &&
            !e.is_paid
        )
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [expenses, currentMonth]
  );

  // Despesa total do mês (saídas da conta + faturas em aberto)
  const monthExpenseTotal = monthAccountSpent + monthOpenCardInvoice;

  // Total em conta no mês (entradas - saídas da conta)
  const totalInAccountMonth = monthIncomeTotal - monthAccountSpent;

  // Extrato unificado (entradas + gastos) do mês
  const statementItems = useMemo<StatementItem[]>(() => {
    const entries: StatementItem[] = accountEntries
      .filter((e) => e.month_key === currentMonth)
      .map((e) => {
        const acc = accounts.find((a) => a.id === e.account_id);
        const owner = acc ? getMemberName(acc.member_id) : '';
        return {
          id: `ent-${e.id}`,
          kind: 'entry',
          description: e.description,
          amount: Number(e.amount) || 0,
          meta: `Entrada${owner ? ` · ${owner}` : ''}`,
          memberName: owner,
          sourceLabel: acc ? acc.name : 'Conta',
          createdAt: e.created_at ?? '',
        };
      });

    const exps: StatementItem[] = expenses
      .filter((e) => (e.month_key || (e.spent_at || e.created_at || '').slice(0, 7)) === currentMonth)
      .map((e) => ({
        id: `exp-${e.id}`,
        kind: 'expense',
        description: e.description,
        amount: Number(e.amount) || 0,
        meta: `${e.paid_by} · ${e.category}`,
        memberName: e.paid_by,
        sourceLabel: getSourceLabel(e),
        isCard: e.payment_method === 'credit_card',
        isPaid: Boolean(e.is_paid),
        installmentLabel: e.installment_label,
        createdAt: e.created_at ?? '',
        rawExpense: e,
      }));

    return [...entries, ...exps]
      .filter((item) => {
        if (statementFilter !== 'all' && item.kind !== statementFilter) return false;
        if (filterMember !== 'all' && item.memberName !== filterMember) return false;
        return true;
      })
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  }, [accountEntries, expenses, accounts, currentMonth, statementFilter, filterMember, getMemberName, getSourceLabel]);

  const latestFourItems = useMemo(() => {
    return expenses
      .filter((e) => (e.month_key || (e.spent_at || e.created_at || '').slice(0, 7)) === currentMonth)
      .slice(0, 4);
  }, [expenses, currentMonth]);

  const cardInvoicesInMonth = useMemo(() => {
    return cards.map((card) => {
      const items = expenses.filter(
        (e) =>
          (e.month_key || (e.spent_at || e.created_at || '').slice(0, 7)) === currentMonth &&
          e.payment_method === 'credit_card' &&
          e.credit_card_id === card.id
      );
      const openItems = items.filter((e) => !e.is_paid);
      const totalAmount = items.reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const openAmount = openItems.reduce((s, e) => s + (Number(e.amount) || 0), 0);
      return {
        card,
        totalAmount,
        openAmount,
        openItemIds: openItems.map((e) => e.id),
        isSettled: totalAmount > 0 && openAmount === 0,
      };
    });
  }, [cards, expenses, currentMonth]);

  const forecastMonths = useMemo(() => {
    const base = currentMonth || '2026-12';
    return [0, 1, 2, 3, 4, 5].map((offset) => {
      const ym = addMonthsKey(base, offset);
      const accountOpening = accounts.reduce((sum, acc) => sum + getAccountTotalForMonth(acc.id, ym), 0);
      const monthItems = expenses.filter(
        (e) => (e.month_key || (e.spent_at || e.created_at || '').slice(0, 7)) === ym
      );
      const cashOut = monthItems
        .filter((e) => (e.payment_method ?? 'account') === 'account')
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
      const openCardOut = monthItems
        .filter((e) => e.payment_method === 'credit_card' && !e.is_paid)
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

      const net = accountOpening - cashOut - openCardOut;
      return {
        ym,
        label: formatMonthLabel(ym),
        accountOpening,
        cashOut,
        openCardOut,
        net,
      };
    });
  }, [currentMonth, accounts, expenses, getAccountTotalForMonth]);

  const handleAddAccountEntry = async (accountId: string) => {
    if (!activeGroupId || !currentMonth) return;
    const val = parseCommaDot(entryAmountDrafts[accountId] ?? '');
    const description = (entryDescDrafts[accountId] ?? '').trim();

    if (val <= 0 || !description) {
      notify('Informe valor e descrição (ex: Salário, Férias).');
      return;
    }

    setSaving(true);
    const { error } = await supabase.from('account_entries').insert([
      {
        group_id: activeGroupId,
        account_id: accountId,
        month_key: currentMonth,
        description,
        amount: val,
      },
    ]);
    setSaving(false);

    if (error) {
      notify(getErrorMessage(error));
      return;
    }

    setEntryAmountDrafts((prev) => ({ ...prev, [accountId]: '' }));
    setEntryDescDrafts((prev) => ({ ...prev, [accountId]: '' }));
    await loadGroup(activeGroupId);
    notify('Receita adicionada.');
  };

  const handleUpdateAccountEntry = async (entry: AccountEntry) => {
    const val = parseCommaDot(editingEntryAmount);
    const description = editingEntryDesc.trim();
    if (val <= 0 || !description) {
      notify('Informe valor e descrição válidos.');
      return;
    }

    setSaving(true);
    const { error } = await supabase
      .from('account_entries')
      .update({ description, amount: val })
      .eq('id', entry.id);
    setSaving(false);

    if (error) {
      notify(getErrorMessage(error));
      return;
    }

    setEditingEntryId(null);
    await loadGroup(activeGroupId);
    notify('Entrada atualizada.');
  };

  const handleDeleteAccountEntry = async (entryId: string) => {
    setSaving(true);
    const { error } = await supabase.from('account_entries').delete().eq('id', entryId);
    setSaving(false);

    if (error) {
      notify(getErrorMessage(error));
      return;
    }

    if (editingEntryId === entryId) setEditingEntryId(null);
    await loadGroup(activeGroupId);
    notify('Entrada removida.');
  };

  const handleAddExpense = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const totalVal = parseCommaDot(amount);
    if (!desc.trim() || totalVal <= 0 || !activeGroupId) {
      notify('Informe descrição e valor.');
      return;
    }

    if (paymentMethod === 'account' && !selectedAccountId) {
      notify('Crie ou selecione uma conta primeiro.');
      return;
    }

    if (paymentMethod === 'credit_card' && !selectedCardId) {
      notify('Crie ou selecione um cartão primeiro.');
      return;
    }

    const count = Math.max(1, Math.min(48, Number(installments) || 1));
    const perInstallment = Number((totalVal / count).toFixed(2));
    const activeYm = currentMonth || (todayDate || '2026-12-30').slice(0, 7);
    const startOffset = paymentMethod === 'credit_card' ? 1 : 0;

    const groupUuid =
      typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());

    const rows = Array.from({ length: count }, (_, idx) => {
      const targetYm = addMonthsKey(activeYm, startOffset + idx);
      return {
        group_id: activeGroupId,
        description: desc.trim(),
        amount: perInstallment,
        paid_by: paidBy || currentUser || 'Você',
        category,
        payment_method: paymentMethod,
        account_id: paymentMethod === 'account' ? selectedAccountId : null,
        credit_card_id: paymentMethod === 'credit_card' ? selectedCardId : null,
        spent_at: idx === 0 && startOffset === 0 ? todayDate || `${targetYm}-01` : `${targetYm}-01`,
        month_key: targetYm,
        installment_label: count > 1 ? `${idx + 1}/${count}` : null,
        installment_group: count > 1 ? groupUuid : null,
        is_paid: false,
        is_invoice_payment: false,
      };
    });

    setSaving(true);
    const { error } = await supabase.from('expenses').insert(rows);
    setSaving(false);

    if (error) {
      notify(getErrorMessage(error));
      return;
    }

    setDesc('');
    setAmount('');
    setInstallments(1);
    await loadGroup(activeGroupId);

    if (paymentMethod === 'credit_card') {
      notify(
        count > 1
          ? `Crédito em ${count}x a partir de ${formatMonthLabel(addMonthsKey(activeYm, startOffset))}.`
          : `Lançado na fatura de ${formatMonthLabel(addMonthsKey(activeYm, startOffset))}.`
      );
    } else {
      notify(count > 1 ? `Parcelado em ${count}x na conta.` : 'Debitado da conta.');
    }
  };

  const handlePayCardInvoice = async (
    card: CreditCardItem,
    openAmount: number,
    openItemIds: string[]
  ) => {
    if (!activeGroupId || !currentMonth || openAmount <= 0 || openItemIds.length === 0) return;

    const targetAccountId = payCardAccountMap[card.id] || selectedAccountId || accounts[0]?.id;
    if (!targetAccountId) {
      notify('Crie uma conta antes de quitar a fatura.');
      return;
    }

    setSaving(true);

    const { error: insertErr } = await supabase.from('expenses').insert([
      {
        group_id: activeGroupId,
        description: `Fatura ${card.name} (${formatMonthLabel(currentMonth)})`,
        amount: openAmount,
        paid_by: currentUser || 'Você',
        category: 'Casa',
        payment_method: 'account',
        account_id: targetAccountId,
        credit_card_id: card.id,
        spent_at: todayDate || `${currentMonth}-01`,
        month_key: currentMonth,
        is_paid: true,
        is_invoice_payment: true,
      },
    ]);

    if (insertErr) {
      setSaving(false);
      notify(getErrorMessage(insertErr));
      return;
    }

    const { error: updateErr } = await supabase
      .from('expenses')
      .update({ is_paid: true })
      .in('id', openItemIds);

    setSaving(false);

    if (updateErr) {
      notify(getErrorMessage(updateErr));
      return;
    }

    await loadGroup(activeGroupId);
    notify(`Fatura ${card.name} quitada.`);
  };

  const handleDeleteExpense = async (item: Expense) => {
    if (item.is_invoice_payment && item.credit_card_id && item.month_key) {
      await supabase
        .from('expenses')
        .update({ is_paid: false })
        .eq('group_id', activeGroupId)
        .eq('payment_method', 'credit_card')
        .eq('credit_card_id', item.credit_card_id)
        .eq('month_key', item.month_key);
    }

    await supabase.from('expenses').delete().eq('id', item.id);
    await loadGroup(activeGroupId);
    notify('Removido.');
  };

  const handleAddAccount = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = newAccName.trim();
    if (!name || !activeGroupId || !newAccMemberId) return;

    setSaving(true);
    const { error } = await supabase
      .from('accounts')
      .insert([{ group_id: activeGroupId, member_id: newAccMemberId, name }]);
    setSaving(false);

    if (error) {
      notify(getErrorMessage(error));
      return;
    }

    setNewAccName('');
    await loadGroup(activeGroupId);
    notify(`Conta "${name}" criada.`);
  };

  const handleDeleteAccount = async (accountId: string) => {
    await supabase.from('accounts').delete().eq('id', accountId);
    await loadGroup(activeGroupId);
    notify('Conta removida.');
  };

  const handleAddCard = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = newCardName.trim();
    if (!name || !activeGroupId || !newCardMemberId) return;

    setSaving(true);
    const { error } = await supabase.from('credit_cards').insert([
      {
        group_id: activeGroupId,
        member_id: newCardMemberId,
        name,
        closing_day: Math.min(31, Math.max(1, Number(newCardClosing) || 25)),
        due_day: Math.min(31, Math.max(1, Number(newCardDue) || 5)),
      },
    ]);
    setSaving(false);

    if (error) {
      notify(getErrorMessage(error));
      return;
    }

    setNewCardName('');
    await loadGroup(activeGroupId);
    notify(`Cartão "${name}" adicionado.`);
  };

  const handleDeleteCard = async (cardId: string) => {
    await supabase.from('credit_cards').delete().eq('id', cardId);
    await loadGroup(activeGroupId);
    notify('Cartão removido.');
  };

  const handleAddMember = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = newMemberName.trim();
    if (!name || !activeGroupId) return;
    const { data: createdMem, error } = await supabase
      .from('group_members')
      .insert([{ group_id: activeGroupId, display_name: name, role: 'Membro', color_idx: members.length % 4 }])
      .select()
      .single<GroupMember>();

    if (error) {
      notify(getErrorMessage(error));
      return;
    }

    if (createdMem) {
      await supabase.from('accounts').insert([
        { group_id: activeGroupId, member_id: createdMem.id, name: `Conta ${name}` },
      ]);
    }

    setNewMemberName('');
    await loadGroup(activeGroupId);
    notify(`${name} entrou no grupo.`);
  };

  const handleRenameMember = async (member: GroupMember, nextNameRaw: string) => {
    const nextName = nextNameRaw.trim();
    if (!nextName || !activeGroupId) return;
    if (nextName === member.display_name) {
      setEditingMemberId(null);
      return;
    }

    const oldName = member.display_name;
    setSaving(true);

    const { error } = await supabase
      .from('group_members')
      .update({ display_name: nextName })
      .eq('id', member.id);

    if (error) {
      setSaving(false);
      notify(getErrorMessage(error));
      return;
    }

    await supabase
      .from('expenses')
      .update({ paid_by: nextName })
      .eq('group_id', activeGroupId)
      .eq('paid_by', oldName);

    if (currentUser === oldName) setCurrentUser(nextName);
    if (paidBy === oldName) setPaidBy(nextName);
    if (filterMember === oldName) setFilterMember(nextName);

    setEditingMemberId(null);
    setSaving(false);
    await loadGroup(activeGroupId);
    notify('Nome atualizado.');
  };

  const handleDeleteMember = async (member: GroupMember) => {
    if (!activeGroupId) return;
    if (members.length <= 1) {
      notify('O grupo precisa de pelo menos 1 pessoa.');
      return;
    }

    setSaving(true);
    const { error } = await supabase.from('group_members').delete().eq('id', member.id);
    setSaving(false);

    if (error) {
      notify(getErrorMessage(error));
      return;
    }

    const remaining = members.filter((m) => m.id !== member.id);
    const fallback = remaining[0]?.display_name ?? '';
    if (currentUser === member.display_name) setCurrentUser(fallback);
    if (paidBy === member.display_name) setPaidBy(fallback);
    if (filterMember === member.display_name) setFilterMember('all');
    if (editingMemberId === member.id) setEditingMemberId(null);

    await loadGroup(activeGroupId);
    notify(`${member.display_name} removida do grupo.`);
  };

  const handleCreateGroup = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = newGroupName.trim();
    if (!name) return;
    const { data: created } = await supabase
      .from('groups')
      .insert([{ name }])
      .select()
      .single<Group>();
    if (!created) return;

    const { data: mem } = await supabase
      .from('group_members')
      .insert([{ group_id: created.id, display_name: currentUser || 'Você', role: 'Admin', color_idx: 0 }])
      .select()
      .single<GroupMember>();

    if (mem) {
      await supabase.from('accounts').insert([
        { group_id: created.id, member_id: mem.id, name: `Conta ${mem.display_name}` },
      ]);
    }

    setGroups((prev) => [...prev, created]);
    setActiveGroupId(created.id);
    window.localStorage.setItem('ng_group', created.id);
    setNewGroupName('');
    setEditingMemberId(null);
    await loadGroup(created.id);
    notify(`Grupo "${name}" criado.`);
  };

  const inviteLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?grupo=${activeGroup.invite_code}`
      : `/?grupo=${activeGroup.invite_code}`;

  const copyInvite = () => {
    void navigator.clipboard?.writeText(inviteLink).catch(() => {});
    notify('Link copiado.');
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#FFFDF7] text-black flex items-center justify-center p-6 font-bold">
        <div className="border-[3px] border-black bg-[#FFEB3B] px-6 py-4 shadow-[4px_4px_0_#000]">
          CARREGANDO...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#FFFDF7] text-black pb-24">
      {toast && (
        <div className="fixed bottom-24 left-4 right-4 z-[500] max-w-md mx-auto border-[3px] border-black bg-black text-[#FFEB3B] px-4 py-3 font-bold text-sm shadow-[4px_4px_0_#FF5252] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* TOPO */}
      <header className="sticky top-0 z-[100] bg-[#FFEB3B] border-b-[3px] border-black">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 border-[3px] border-black bg-white flex items-center justify-center shrink-0 shadow-[2px_2px_0_#000]">
              <Wallet className="w-5 h-5" />
            </div>
            <select
              value={activeGroupId}
              onChange={(e) => {
                setActiveGroupId(e.target.value);
                window.localStorage.setItem('ng_group', e.target.value);
                setEditingMemberId(null);
                setEditingEntryId(null);
                void loadGroup(e.target.value);
              }}
              className="font-bold text-base bg-white border-[2px] border-black px-2 py-1 truncate focus:outline-none"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={currentUser}
              onChange={(e) => {
                setCurrentUser(e.target.value);
                setPaidBy(e.target.value);
              }}
              className="text-xs font-bold bg-white border-[2px] border-black px-2 py-1.5 focus:outline-none"
            >
              {members.map((m) => (
                <option key={m.id} value={m.display_name}>
                  {m.display_name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={copyInvite}
              className="border-[2px] border-black bg-[#2196F3] text-white p-1.5 shadow-[2px_2px_0_#000] active:translate-x-[1px] active:translate-y-[1px]"
              aria-label="Copiar convite"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-4 space-y-4">
        {/* RESUMO DO MÊS: TOTAL EM CONTA, DESPESA, RECEITA */}
        <section className="grid grid-cols-3 gap-2">
          <div
            className={`border-[3px] border-black p-2.5 shadow-[4px_4px_0_#000] ${
              totalInAccountMonth >= 0 ? 'bg-white text-black' : 'bg-[#FF5252] text-white'
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">Total em conta</p>
            <p className="text-sm font-bold mt-0.5 tabular-nums truncate">
              {formatCurrency(totalInAccountMonth)}
            </p>
          </div>

          <div className="border-[3px] border-black bg-[#FF5252] text-white p-2.5 shadow-[4px_4px_0_#000]">
            <p className="text-[10px] font-bold uppercase tracking-wider">Despesa mês</p>
            <p className="text-sm font-bold mt-0.5 tabular-nums truncate">
              {formatCurrency(monthExpenseTotal)}
            </p>
          </div>

          <div className="border-[3px] border-black bg-[#2196F3] text-white p-2.5 shadow-[4px_4px_0_#000]">
            <p className="text-[10px] font-bold uppercase tracking-wider">Receita mês</p>
            <p className="text-sm font-bold mt-0.5 tabular-nums truncate">
              {formatCurrency(monthIncomeTotal)}
            </p>
          </div>
        </section>

        {/* ABA 1: LANÇAR */}
        {tab === 'lancar' && (
          <section className="space-y-4">
            <form
              onSubmit={(e) => void handleAddExpense(e)}
              className="border-[3px] border-black bg-white p-4 shadow-[4px_4px_0_#000] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h1 className="text-lg font-bold uppercase">Novo gasto</h1>
                <input
                  type="month"
                  value={currentMonth}
                  onChange={(e) => setCurrentMonth(e.target.value)}
                  className="border-[2px] border-black bg-[#FFFDF7] px-2 py-1 text-xs font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('account')}
                  className={`border-[2px] border-black py-2 px-3 font-bold text-xs uppercase flex items-center justify-center gap-1.5 ${
                    paymentMethod === 'account' ? 'bg-[#FFEB3B] shadow-[2px_2px_0_#000]' : 'bg-white'
                  }`}
                >
                  <Landmark className="w-4 h-4" />
                  <span>Sai da Conta</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('credit_card')}
                  className={`border-[2px] border-black py-2 px-3 font-bold text-xs uppercase flex items-center justify-center gap-1.5 ${
                    paymentMethod === 'credit_card'
                      ? 'bg-[#2196F3] text-white shadow-[2px_2px_0_#000]'
                      : 'bg-white'
                  }`}
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Cartão Crédito</span>
                </button>
              </div>

              {paymentMethod === 'account' ? (
                <div>
                  <label className="block text-xs font-bold uppercase mb-1">Qual conta?</label>
                  {accounts.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setTab('grupo')}
                      className="w-full border-[2px] border-black bg-[#FF5252] text-white py-2 px-3 text-xs font-bold"
                    >
                      Nenhuma conta cadastrada — tocar para criar
                    </button>
                  ) : (
                    <select
                      value={selectedAccountId}
                      onChange={(e) => setSelectedAccountId(e.target.value)}
                      className="w-full border-[2px] border-black px-3 py-2 text-sm font-bold bg-white"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({getMemberName(acc.member_id)})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold uppercase mb-1">
                    Qual cartão? (fatura no próximo mês)
                  </label>
                  {cards.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setTab('grupo')}
                      className="w-full border-[2px] border-black bg-[#FF5252] text-white py-2 px-3 text-xs font-bold"
                    >
                      Nenhum cartão cadastrado — tocar para criar
                    </button>
                  ) : (
                    <select
                      value={selectedCardId}
                      onChange={(e) => setSelectedCardId(e.target.value)}
                      className="w-full border-[2px] border-black px-3 py-2 text-sm font-bold bg-white"
                    >
                      {cards.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({getMemberName(c.member_id)} · fecha dia {c.closing_day})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase mb-1">Valor total</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={amount}
                    onChange={(e) => setAmount(maskCommaDotInput(e.target.value))}
                    placeholder="1,250.50"
                    className="w-full border-[2px] border-black px-3 py-2 font-bold text-base tabular-nums focus:outline-none focus:ring-2 focus:ring-[#FFEB3B] focus:ring-offset-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase mb-1">Parcelamento</label>
                  <select
                    value={installments}
                    onChange={(e) => setInstallments(Number(e.target.value))}
                    className="w-full border-[2px] border-black px-3 py-2 font-bold text-base bg-white focus:outline-none"
                  >
                    {[1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24].map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? 'À vista (1x)' : `Parcelado ${n}x`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase mb-1">Descrição</label>
                <input
                  type="text"
                  required
                  value={desc}
                  onChange={(e) => setDesc(e.target.value)}
                  placeholder="Ex: Supermercado, Farmácia, Geladeira"
                  className="w-full border-[2px] border-black px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#FFEB3B] focus:ring-offset-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase mb-1">Quem lançou</label>
                  <select
                    value={paidBy}
                    onChange={(e) => setPaidBy(e.target.value)}
                    className="w-full border-[2px] border-black px-2.5 py-2 text-sm font-bold bg-white"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.display_name}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase mb-1">Categoria</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full border-[2px] border-black px-2.5 py-2 text-sm font-bold bg-white"
                  >
                    {DEFAULT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full border-[3px] border-black bg-[#FFEB3B] text-black font-bold py-3 shadow-[4px_4px_0_#000] hover:bg-[#f5de16] active:translate-x-[1px] active:translate-y-[1px] flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Plus className="w-5 h-5" />
                <span>{saving ? 'Salvando...' : 'Salvar gasto'}</span>
              </button>
            </form>

            {/* ÚLTIMOS 4 LANÇAMENTOS */}
            <div className="border-[3px] border-black bg-white shadow-[4px_4px_0_#000]">
              <div className="px-4 py-3 border-b-[3px] border-black flex items-center justify-between gap-2 bg-[#FFFDF7]">
                <span className="font-bold text-sm uppercase">Últimos 4 lançamentos</span>
                <button
                  type="button"
                  onClick={() => setTab('extrato')}
                  className="border-[2px] border-black bg-[#FFEB3B] px-2.5 py-1 text-xs font-bold uppercase"
                >
                  Ver tudo
                </button>
              </div>

              {latestFourItems.length === 0 ? (
                <div className="p-5 text-center text-sm font-medium text-neutral-600">
                  Sem lançamentos neste mês.
                </div>
              ) : (
                <ul className="divide-y-[2px] divide-black">
                  {latestFourItems.map((item) => {
                    const isCard = item.payment_method === 'credit_card';
                    return (
                      <li key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`font-bold text-sm truncate ${
                                isCard && item.is_paid ? 'line-through opacity-60' : ''
                              }`}
                            >
                              {item.description}
                            </span>
                            {item.installment_label && (
                              <span className="text-[10px] font-bold border-[2px] border-black bg-[#FFEB3B] px-1.5 py-0.5">
                                {item.installment_label}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-neutral-600 font-medium">
                            {item.paid_by} · {getSourceLabel(item)}
                          </p>
                        </div>
                        <span className="font-bold text-sm tabular-nums shrink-0">
                          -{formatCurrency(item.amount)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        )}

        {/* ABA 2: EXTRATO GERAL (ENTRADAS + SAÍDAS) */}
        {tab === 'extrato' && (
          <section className="border-[3px] border-black bg-white shadow-[4px_4px_0_#000]">
            <div className="px-4 py-3 border-b-[3px] border-black bg-[#FFFDF7] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h1 className="font-bold text-sm uppercase">
                  Extrato {formatMonthLabel(currentMonth)}
                </h1>
                <div className="flex items-center gap-1.5">
                  <input
                    type="month"
                    value={currentMonth}
                    onChange={(e) => setCurrentMonth(e.target.value)}
                    className="border-[2px] border-black bg-white px-2 py-1 text-xs font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => void loadGroup(activeGroupId)}
                    className="border-[2px] border-black bg-white p-1"
                    aria-label="Atualizar"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'Tudo' },
                      { id: 'entry', label: 'Entradas' },
                      { id: 'expense', label: 'Saídas' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStatementFilter(f.id)}
                      className={`border-[2px] border-black px-2.5 py-1 text-xs font-bold uppercase ${
                        statementFilter === f.id ? 'bg-[#FFEB3B]' : 'bg-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <select
                  value={filterMember}
                  onChange={(e) => setFilterMember(e.target.value)}
                  className="border-[2px] border-black bg-white px-2 py-1 text-xs font-bold"
                >
                  <option value="all">Todos</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.display_name}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {statementItems.length === 0 ? (
              <div className="p-6 text-center text-sm font-medium text-neutral-600">
                Nada encontrado neste filtro.
              </div>
            ) : (
              <ul className="divide-y-[2px] divide-black">
                {statementItems.map((item, idx) => {
                  const isEntry = item.kind === 'entry';
                  return (
                    <li
                      key={item.id}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                      style={{ backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#FFFDF7' }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isEntry ? (
                            <ArrowUpRight className="w-4 h-4 text-[#2196F3] shrink-0" />
                          ) : (
                            <ArrowDownRight className="w-4 h-4 text-[#FF5252] shrink-0" />
                          )}
                          <span
                            className={`font-bold text-sm truncate ${
                              item.isCard && item.isPaid ? 'line-through opacity-60' : ''
                            }`}
                          >
                            {item.description}
                          </span>
                          {item.installmentLabel && (
                            <span className="text-[10px] font-bold border-[2px] border-black bg-[#FFEB3B] px-1.5 py-0.5">
                              {item.installmentLabel}
                            </span>
                          )}
                          <span
                            className={`text-[10px] font-bold border-[2px] border-black px-1.5 py-0.5 ${
                              isEntry
                                ? 'bg-[#FFEB3B] text-black'
                                : item.isCard
                                ? 'bg-[#2196F3] text-white'
                                : 'bg-white text-black'
                            }`}
                          >
                            {item.sourceLabel}
                          </span>
                          {item.isCard && item.isPaid && (
                            <span className="text-[10px] font-bold border-[2px] border-black bg-[#FFEB3B] px-1.5 py-0.5">
                              Fatura paga
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-neutral-600 font-medium mt-0.5">{item.meta}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-bold text-sm tabular-nums ${
                            isEntry ? 'text-[#1565C0]' : 'text-black'
                          }`}
                        >
                          {isEntry ? '+' : '-'}
                          {formatCurrency(item.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEntry) {
                              void handleDeleteAccountEntry(item.id.replace('ent-', ''));
                            } else if (item.rawExpense) {
                              void handleDeleteExpense(item.rawExpense);
                            }
                          }}
                          className="border-[2px] border-black bg-[#FF5252] text-white p-1.5"
                          aria-label="Excluir"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* ABA 3: CONTAS, ENTRADAS, FATURAS & PROJEÇÃO */}
        {tab === 'futuro' && (
          <section className="space-y-4">
            <div className="border-[3px] border-black bg-white p-4 shadow-[4px_4px_0_#000] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase">Entradas em conta</span>
                <input
                  type="month"
                  value={currentMonth}
                  onChange={(e) => {
                    setCurrentMonth(e.target.value);
                    setEditingEntryId(null);
                  }}
                  className="border-[2px] border-black bg-[#FFEB3B] px-2 py-1 text-xs font-bold"
                />
              </div>

              {accounts.length === 0 ? (
                <p className="text-xs font-medium text-neutral-600">
                  Cadastre contas na aba Grupo para adicionar receitas e saldos.
                </p>
              ) : (
                <div className="space-y-4">
                  {accounts.map((acc) => {
                    const entriesForAcc = accountEntries.filter(
                      (e) => e.account_id === acc.id && e.month_key === currentMonth
                    );
                    const accTotal = entriesForAcc.reduce((s, e) => s + (Number(e.amount) || 0), 0);

                    return (
                      <div key={acc.id} className="border-[2px] border-black bg-[#FFFDF7] p-3 space-y-3">
                        <div className="flex items-center justify-between gap-2 border-b-[2px] border-black pb-2">
                          <span className="font-bold text-xs uppercase">
                            {acc.name} ({getMemberName(acc.member_id)})
                          </span>
                          <span className="border-[2px] border-black bg-[#FFEB3B] px-2 py-0.5 text-xs font-bold tabular-nums">
                            {formatCurrency(accTotal)}
                          </span>
                        </div>

                        <div className="space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={entryAmountDrafts[acc.id] ?? ''}
                              onChange={(e) =>
                                setEntryAmountDrafts((prev) => ({
                                  ...prev,
                                  [acc.id]: maskCommaDotInput(e.target.value),
                                }))
                              }
                              placeholder="Valor (ex: 3,500.00)"
                              className="w-full border-[2px] border-black bg-white px-2.5 py-1.5 font-bold text-sm tabular-nums"
                            />
                            <input
                              type="text"
                              value={entryDescDrafts[acc.id] ?? ''}
                              onChange={(e) =>
                                setEntryDescDrafts((prev) => ({ ...prev, [acc.id]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleAddAccountEntry(acc.id);
                                }
                              }}
                              placeholder="Descrição (Salário, Férias, 13º)"
                              className="w-full border-[2px] border-black bg-white px-2.5 py-1.5 text-xs font-medium"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleAddAccountEntry(acc.id)}
                            className="w-full border-[2px] border-black bg-[#2196F3] text-white py-1.5 font-bold text-xs uppercase flex items-center justify-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Adicionar receita</span>
                          </button>
                        </div>

                        {entriesForAcc.length > 0 && (
                          <ul className="divide-y-[2px] divide-black border-[2px] border-black bg-white">
                            {entriesForAcc.map((entry) => {
                              const isEditing = editingEntryId === entry.id;
                              return (
                                <li key={entry.id} className="px-2.5 py-2 space-y-2">
                                  {isEditing ? (
                                    <div className="space-y-2">
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          value={editingEntryAmount}
                                          onChange={(e) =>
                                            setEditingEntryAmount(maskCommaDotInput(e.target.value))
                                          }
                                          className="border-[2px] border-black px-2 py-1 text-xs font-bold tabular-nums"
                                          autoFocus
                                        />
                                        <input
                                          type="text"
                                          value={editingEntryDesc}
                                          onChange={(e) => setEditingEntryDesc(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              void handleUpdateAccountEntry(entry);
                                            }
                                            if (e.key === 'Escape') setEditingEntryId(null);
                                          }}
                                          className="border-[2px] border-black px-2 py-1 text-xs font-medium"
                                        />
                                      </div>
                                      <div className="flex justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => setEditingEntryId(null)}
                                          className="border-[2px] border-black bg-white px-2 py-1 text-[11px] font-bold flex items-center gap-0.5"
                                        >
                                          <X className="w-3 h-3" />
                                          Cancelar
                                        </button>
                                        <button
                                          type="button"
                                          disabled={saving}
                                          onClick={() => void handleUpdateAccountEntry(entry)}
                                          className="border-[2px] border-black bg-[#FFEB3B] px-2.5 py-1 text-[11px] font-bold"
                                        >
                                          Salvar
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold truncate">{entry.description}</p>
                                        <p className="text-xs font-bold tabular-nums text-neutral-700">
                                          +{formatCurrency(entry.amount)}
                                        </p>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingEntryId(entry.id);
                                            setEditingEntryAmount(formatCommaDot(entry.amount));
                                            setEditingEntryDesc(entry.description);
                                          }}
                                          className="border-[2px] border-black bg-white p-1.5"
                                          aria-label="Editar entrada"
                                        >
                                          <Pencil className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={saving}
                                          onClick={() => void handleDeleteAccountEntry(entry.id)}
                                          className="border-[2px] border-black bg-[#FF5252] text-white p-1.5"
                                          aria-label="Excluir entrada"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {cards.length > 0 && (
              <div className="border-[3px] border-black bg-white p-4 shadow-[4px_4px_0_#000] space-y-3">
                <span className="block text-xs font-bold uppercase">
                  Faturas de {formatMonthLabel(currentMonth)}
                </span>

                <div className="space-y-3">
                  {cardInvoicesInMonth.map(({ card, totalAmount, openAmount, openItemIds, isSettled }) => (
                    <div key={card.id} className="border-[2px] border-black bg-[#FFFDF7] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-xs uppercase">
                            {card.name} ({getMemberName(card.member_id)})
                          </p>
                          <p className="text-[11px] text-neutral-600 font-medium">
                            Vence dia {card.due_day} · Total: {formatCurrency(totalAmount)}
                          </p>
                        </div>

                        {isSettled ? (
                          <span className="border-[2px] border-black bg-[#FFEB3B] px-2.5 py-1 text-xs font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Quitada
                          </span>
                        ) : (
                          <span className="font-bold text-sm tabular-nums">
                            {formatCurrency(openAmount)}
                          </span>
                        )}
                      </div>

                      {openAmount > 0 && (
                        <div className="flex gap-2 pt-1">
                          <select
                            value={payCardAccountMap[card.id] || selectedAccountId || accounts[0]?.id || ''}
                            onChange={(e) =>
                              setPayCardAccountMap((prev) => ({ ...prev, [card.id]: e.target.value }))
                            }
                            className="flex-1 min-w-0 border-[2px] border-black bg-white px-2.5 py-1.5 text-xs font-bold"
                          >
                            {accounts.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                Pagar com {acc.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={saving || accounts.length === 0}
                            onClick={() => void handlePayCardInvoice(card, openAmount, openItemIds)}
                            className="border-[2px] border-black bg-[#2196F3] text-white px-3 py-1.5 text-xs font-bold shrink-0 disabled:opacity-50"
                          >
                            Quitar fatura
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-[3px] border-black bg-white shadow-[4px_4px_0_#000] divide-y-[2px] divide-black">
              <div className="px-4 py-3 bg-[#2196F3] text-white font-bold text-sm uppercase">
                Projeção 6 meses
              </div>
              {forecastMonths.map((m) => (
                <div key={m.ym} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-sm">{m.label}</p>
                    <p className="text-[11px] text-neutral-700 font-medium">
                      Receitas: {formatCurrency(m.accountOpening)} · Saídas: {formatCurrency(m.cashOut)} ·
                      Fatura: {formatCurrency(m.openCardOut)}
                    </p>
                  </div>
                  <span
                    className={`border-[2px] border-black px-2.5 py-1 text-xs font-bold tabular-nums shrink-0 ${
                      m.net >= 0 ? 'bg-[#FFEB3B] text-black' : 'bg-[#FF5252] text-white'
                    }`}
                  >
                    {formatCurrency(m.net)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ABA 4: GRUPO, PESSOAS, CONTAS & CARTÕES */}
        {tab === 'grupo' && (
          <section className="space-y-4">
            <div className="border-[3px] border-black bg-white p-4 shadow-[4px_4px_0_#000] space-y-2">
              <p className="text-xs font-bold uppercase">Link para compartilhar</p>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={inviteLink}
                  className="flex-1 border-[2px] border-black bg-[#FFFDF7] px-3 py-2 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={copyInvite}
                  className="border-[3px] border-black bg-[#FFEB3B] px-3 py-2 font-bold text-xs flex items-center gap-1"
                >
                  <Copy className="w-4 h-4" />
                  Copiar
                </button>
              </div>
            </div>

            <div className="border-[3px] border-black bg-white p-4 shadow-[4px_4px_0_#000] space-y-3">
              <form onSubmit={(e) => void handleAddMember(e)} className="space-y-2">
                <label className="block text-xs font-bold uppercase">Pessoas do grupo</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={newMemberName}
                    onChange={(e) => setNewMemberName(e.target.value)}
                    placeholder="Nome da pessoa"
                    className="flex-1 border-[2px] border-black px-3 py-2 text-sm font-medium"
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="border-[3px] border-black bg-[#2196F3] text-white px-3 py-2 font-bold text-sm flex items-center gap-1"
                  >
                    <UserPlus className="w-4 h-4" />
                    Add
                  </button>
                </div>
              </form>

              <ul className="space-y-2">
                {members.map((m, i) => {
                  const isEditing = editingMemberId === m.id;
                  return (
                    <li
                      key={m.id}
                      className="border-[2px] border-black px-3 py-2 flex items-center justify-between gap-2"
                      style={{ backgroundColor: ACCENT_CHIPS[i % ACCENT_CHIPS.length] }}
                    >
                      {isEditing ? (
                        <input
                          type="text"
                          value={editingMemberName}
                          onChange={(e) => setEditingMemberName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleRenameMember(m, editingMemberName);
                            }
                            if (e.key === 'Escape') setEditingMemberId(null);
                          }}
                          className="flex-1 border-[2px] border-black bg-white px-2 py-1 text-xs font-bold focus:outline-none"
                          autoFocus
                        />
                      ) : (
                        <span className="text-xs font-bold truncate">{m.display_name}</span>
                      )}

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleRenameMember(m, editingMemberName)}
                              className="border-[2px] border-black bg-white px-2 py-1 text-[11px] font-bold"
                            >
                              Salvar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMemberId(null)}
                              className="border-[2px] border-black bg-white px-2 py-1 text-[11px] font-bold"
                            >
                              X
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMemberId(m.id);
                                setEditingMemberName(m.display_name);
                              }}
                              className="border-[2px] border-black bg-white px-2 py-1 text-[11px] font-bold"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={saving || members.length <= 1}
                              onClick={() => void handleDeleteMember(m)}
                              className="border-[2px] border-black bg-[#FF5252] text-white p-1 disabled:opacity-40"
                              aria-label={`Excluir ${m.display_name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="border-[3px] border-black bg-white p-4 shadow-[4px_4px_0_#000] space-y-3">
              <form onSubmit={(e) => void handleAddAccount(e)} className="space-y-2">
                <label className="block text-xs font-bold uppercase">Contas por pessoa</label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newAccMemberId}
                    onChange={(e) => setNewAccMemberId(e.target.value)}
                    className="border-[2px] border-black bg-white px-2.5 py-2 text-xs font-bold"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={newAccName}
                    onChange={(e) => setNewAccName(e.target.value)}
                    placeholder="Ex: Nubank, Itaú"
                    className="border-[2px] border-black px-2.5 py-2 text-xs font-medium"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full border-[2px] border-black bg-[#FFEB3B] py-2 font-bold text-xs uppercase"
                >
                  + Adicionar conta
                </button>
              </form>

              {accounts.length > 0 && (
                <ul className="divide-y-[2px] divide-black border-[2px] border-black">
                  {accounts.map((acc) => (
                    <li key={acc.id} className="px-3 py-2 flex items-center justify-between text-xs font-bold">
                      <span>
                        {acc.name} · {getAccountMemberName(acc.id)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAccount(acc.id)}
                        className="border-[2px] border-black bg-[#FF5252] text-white p-1"
                        aria-label="Excluir conta"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-[3px] border-black bg-white p-4 shadow-[4px_4px_0_#000] space-y-3">
              <form onSubmit={(e) => void handleAddCard(e)} className="space-y-2">
                <label className="block text-xs font-bold uppercase">Cartões de crédito por pessoa</label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newCardMemberId}
                    onChange={(e) => setNewCardMemberId(e.target.value)}
                    className="border-[2px] border-black bg-white px-2.5 py-2 text-xs font-bold"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={newCardName}
                    onChange={(e) => setNewCardName(e.target.value)}
                    placeholder="Ex: Nubank Roxinho"
                    className="border-[2px] border-black px-2.5 py-2 text-xs font-medium"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase mb-0.5">Dia fechamento</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={newCardClosing}
                      onChange={(e) => setNewCardClosing(Number(e.target.value))}
                      className="w-full border-[2px] border-black px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase mb-0.5">Dia vencimento</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={newCardDue}
                      onChange={(e) => setNewCardDue(Number(e.target.value))}
                      className="w-full border-[2px] border-black px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full border-[2px] border-black bg-[#2196F3] text-white py-2 font-bold text-xs uppercase"
                >
                  + Adicionar cartão
                </button>
              </form>

              {cards.length > 0 && (
                <ul className="divide-y-[2px] divide-black border-[2px] border-black">
                  {cards.map((c) => (
                    <li key={c.id} className="px-3 py-2 flex items-center justify-between text-xs font-bold">
                      <span>
                        {c.name} · {getMemberName(c.member_id)} (fecha {c.closing_day} / vence {c.due_day})
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCard(c.id)}
                        className="border-[2px] border-black bg-[#FF5252] text-white p-1"
                        aria-label="Excluir cartão"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <form
              onSubmit={(e) => void handleCreateGroup(e)}
              className="border-[3px] border-black bg-white p-4 shadow-[4px_4px_0_#000] space-y-2"
            >
              <label className="block text-xs font-bold uppercase">Criar outro grupo</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Ex: Viagem"
                  className="flex-1 border-[2px] border-black px-3 py-2 text-sm font-medium"
                />
                <button
                  type="submit"
                  className="border-[3px] border-black bg-[#FFEB3B] px-4 py-2 font-bold text-sm"
                >
                  Criar
                </button>
              </div>
            </form>
          </section>
        )}
      </main>

      {/* NAVEGAÇÃO INFERIOR MOBILE */}
      <nav className="fixed bottom-0 left-0 right-0 z-[100] bg-white border-t-[3px] border-black">
        <div className="max-w-xl mx-auto grid grid-cols-4">
          {(
            [
              { id: 'lancar', label: 'Lançar', icon: Receipt },
              { id: 'extrato', label: 'Extrato', icon: ListOrdered },
              { id: 'futuro', label: 'Contas', icon: CalendarRange },
              { id: 'grupo', label: 'Grupo', icon: Users },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`py-3 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-[10px] sm:text-xs font-bold uppercase border-r-[2px] last:border-r-0 border-black ${
                  active ? 'bg-[#FFEB3B] text-black' : 'bg-white text-black'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}