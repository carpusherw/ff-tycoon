import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useGameState, type GameStore } from '../app/store';
import { useT } from '../i18n/I18nProvider';
import type { MsgKey } from '../i18n';
import { B } from '../rules/balance';
import { nextDayEffects, rerollCostOf, salaryOf, type EffectTable } from '../rules/effects';
import { isRevealed } from '../rules/guidance';
import type { UpgradeId } from '../rules/catalog';
import { cancelHiring, hireCandidate, hiringSlots, rerollCandidates } from '../rules/staff';
import { buyUpgrade } from '../rules/upgrades';
import type { Candidate, DeptKey, Employee, GameState, Result } from '../rules/types';
import { COUNTRIES } from '../rules/world';
import { runAction } from './actions';
import { DEPT_KEYS, firstLetter, nameLangOf, oneDecimal } from './format';
import { guideAttr } from './guide/GuideBubble';
import { DiceIcon } from './Icons';
import { Tooltip } from './Tooltip';
import { HIRING_UPGRADES, UpgradeList } from './Upgrades';
import { PersonName } from './PersonName';
import { Stars } from './Stars';
import type { HotkeyMap } from './useHotkeys';
import { useBackdropDismiss } from './useBackdropDismiss';
import { useModalKeys } from './useModalKeys';

/** The keys that hire the candidate in each slot; a recruiter's roll has a fourth. */
export const HIRE_KEYS = ['1', '2', '3', '4'];

const MAX_SKILL = Math.max(...Object.values(COUNTRIES).map((c) => c.pool.skillMult));
const PIP_MAX = {
  speed: B.hiring.speed[1] * MAX_SKILL,
  capacity: Math.max(...Object.values(B.hiring.capacity).map(([, max]) => max)),
  winRate: B.hiring.winRate[1] * MAX_SKILL,
};

/**
 * The stats a candidate's card shows for `dept`, in its order: each row's name (`hire.*`) and the reading-a-candidate
 * note's line about it. Win rate is a Sales row only.
 */
export function cardStats(dept: DeptKey): { name: MsgKey; about: MsgKey }[] {
  return [
    { name: 'hire.speed', about: 'guide.note.candidate.speed' },
    { name: 'hire.capacity', about: 'guide.note.candidate.capacity' },
    ...(dept === 'sales' ? [{ name: 'hire.winRate', about: 'guide.note.candidate.winRate' } as const] : []),
    { name: 'hire.potential', about: 'guide.note.candidate.potential' },
  ];
}

export interface HiringDialogProps {
  store: GameStore;
  /** Called after the dialog closes with the department it was hiring for, so focus can go somewhere sensible. */
  onClosed?: (dept: DeptKey) => void;
  /** The reading-a-candidate note is up over the dialog: the dialog's keys wait for it, and focus comes back to the dialog after. */
  noteOpen?: boolean;
}

/** The open hiring session: candidates side by side, Hire, Re-roll and Close. Renders nothing without a session. */
export function HiringDialog({ store, onClosed, noteOpen = false }: HiringDialogProps) {
  const { t, tn, money } = useT();
  const state = useGameState(store, (s) => s);
  const session = state.hiring;
  const [error, setError] = useState<MsgKey | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  // A fresh object per hire, so hiring two people with the same name still re-runs the focus effect.
  const [hired, setHired] = useState<{ name: string } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const reasonId = useId();
  const open = session !== null;
  const dept = session?.dept ?? null;
  // The department is remembered rather than the button that opened the dialog: that button may be
  // gone by the time it closes (the layout changed, or the session came from a save).
  const openDept = useRef<DeptKey | null>(null);

  useEffect(() => {
    if (open) {
      openDept.current = dept;
      dialogRef.current?.focus();
    } else if (openDept.current) {
      const closedDept = openDept.current;
      openDept.current = null;
      onClosed?.(closedDept);
    }
    setError(null);
    setHired(null);
  }, [open, dept, onClosed]);

  const act = (rule: (s: GameState) => Result) => {
    const r = runAction(store, rule);
    setError(r.ok ? null : r.reason);
    return r.ok;
  };
  const hire = (c: Candidate) => {
    if (act((s) => hireCandidate(s, c.candidateId))) setHired({ name: c.name });
  };
  const reroll = () => {
    if (act((s) => rerollCandidates(s, nextDayEffects(s)))) setHired(null);
  };
  const close = () => store.update(cancelHiring);

  // The session keeps the roll's order (hired places included), so hiring one candidate leaves a
  // placeholder and the others stay where they are, also after a save and reload.
  const slots = session ? hiringSlots(session) : [];

  // 1 / 2 / 3 hire the candidate in that slot (a hired slot's key does nothing), R re-rolls; the game's
  // own keys (speed too) are off meanwhile.
  const keys: HotkeyMap = { r: reroll };
  slots.slice(0, HIRE_KEYS.length).forEach((slot, i) => {
    if (slot.kind === 'open') keys[HIRE_KEYS[i]] = () => hire(slot.candidate);
  });
  useModalKeys(open && !noteOpen, dialogRef, close, keys);
  const backdrop = useBackdropDismiss(close);
  // The note took focus as it opened; once it's put away (and the dialog is no longer inert), focus is back in it.
  const noteWasOpen = useRef(false);
  useEffect(() => {
    if (noteOpen) noteWasOpen.current = true;
    else if (noteWasOpen.current) {
      noteWasOpen.current = false;
      dialogRef.current?.focus({ preventScroll: true });
    }
  }, [noteOpen]);

  // The Hire button just pressed is gone, so focus moves to the next candidate's. Once everyone is hired
  // it goes to Re-roll, or to Close when a re-roll can't be afforded, or else to the dialog itself, so it
  // never leaves the dialog.
  useEffect(() => {
    if (!hired) return;
    const root = dialogRef.current;
    if (!root) return;
    const target =
      root.querySelector<HTMLElement>('.cand:not(.is-hired) .btn') ??
      root.querySelector<HTMLElement>('.hire-foot .btn:not(:disabled)') ??
      root.querySelector<HTMLElement>('.ribbon .close') ??
      root;
    target.focus();
  }, [hired]);

  if (!session) return null;

  const fx = nextDayEffects(state);
  // What a re-roll charges today: the job board lowers it.
  const rerollCost = rerollCostOf(fx);
  // Cards and the preview read a salary the way payroll does, for the office and department the candidate would join.
  const pay = (salary: number) =>
    salaryOf(fx, { salary, officeId: session.officeId, dept: session.dept, isOwner: false });
  const canReroll = state.cash >= rerollCost;
  const buy = (id: UpgradeId, officeId: string | null) => runAction(store, (s) => buyUpgrade(s, id, officeId));
  const focused = session.candidates.find((c) => c.candidateId === focusId) ?? session.candidates[0];
  const nameLang = (name: string) => nameLangOf(state, session.officeId, name);
  // The reading-a-candidate note points at the first open candidate's stats.
  const firstOpen = slots.findIndex((slot) => slot.kind === 'open');

  return (
    // Under the note the whole dialog is inert: no focus, no clicks, hidden from screen readers. The note is not inside.
    <div className="dialog-backdrop" inert={noteOpen} {...backdrop}>
      <div
        ref={dialogRef}
        className="card hire"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ '--dept': `var(--${session.dept})`, '--cands': session.rollSize } as CSSProperties}
      >
        <div className="ribbon">
          <div className="ribbon-text">
            <h2 id={titleId}>{t('hire.title', { dept: t(DEPT_KEYS[session.dept]) })}</h2>
            <p role="status">
              {hired
                ? t('hire.hired', { name: hired.name })
                : session.candidates.length === 0
                  ? t('hire.allHired')
                  : tn('hire.hint', session.candidates.length)}
            </p>
          </div>
          <Tooltip text={t('hire.close')} keys={['Esc']}>
            <button type="button" className="close" aria-label={t('hire.close')} aria-keyshortcuts="Escape" onClick={close}>
              <span aria-hidden="true">✕</span>
            </button>
          </Tooltip>
        </div>

        <ul className="cands">
          {slots.map((slot, i) =>
            slot.kind === 'open' ? (
              <CandidateCard
                key={slot.candidate.candidateId}
                candidate={slot.candidate}
                salary={pay(slot.candidate.salary)}
                hotkey={HIRE_KEYS[i]}
                dept={session.dept}
                guide={i === firstOpen}
                nameLang={nameLang(slot.candidate.name)}
                onFocus={() => setFocusId(slot.candidate.candidateId)}
                onHire={() => hire(slot.candidate)}
              />
            ) : (
              <HiredCard key={slot.employeeId} name={slot.name} nameLang={nameLang(slot.name)}
                employee={state.employees.find((e) => e.id === slot.employeeId)} dept={session.dept} fx={fx} />
            ),
          )}
        </ul>

        {focused && (
          <p className="hire-preview">
            {t('hire.preview', { name: focused.name, amount: money(pay(focused.salary)) })}
          </p>
        )}

        <div className="hire-foot">
          <Tooltip text={t('hotkey.reroll')} keys={['R']}>
            <button
              type="button"
              className="btn btn-soft"
              disabled={!canReroll}
              aria-describedby={canReroll ? undefined : reasonId}
              aria-keyshortcuts="R"
              onClick={reroll}
            >
              <DiceIcon /> {t('hire.reroll', { cost: money(rerollCost) })}
            </button>
          </Tooltip>
          {canReroll ? (
            <span>{t('hire.rerollHint')}</span>
          ) : (
            <span id={reasonId} className="error">
              {t('error.cannotAfford')}
            </span>
          )}
        </div>
        {error && (
          <p className="error" role="alert">
            {t(error)}
          </p>
        )}
        {/* The recruiter and the job board come with the department upgrades. */}
        {isRevealed(state, 'deptUpgrades') && (
          <>
            <h3 className="up-group">{t('upgrades.button')}</h3>
            <UpgradeList state={state} ids={HIRING_UPGRADES} officeId={null} onBuy={buy} />
          </>
        )}
      </div>
    </div>
  );
}

interface CandidateCardProps {
  candidate: Candidate;
  /** The monthly salary payroll would charge for this candidate (`salaryOf`), not their base salary. */
  salary: number;
  /** The key that hires this candidate, if any. */
  hotkey?: string;
  dept: DeptKey;
  /** The language the candidate's name is written in (`nameLangOf`), for the name and its avatar letter. */
  nameLang: string | undefined;
  /** Its stats are the reading-a-candidate note's target. */
  guide?: boolean;
  onFocus: () => void;
  onHire: () => void;
}

/**
 * A hired candidate's slot: the card stays laid out but invisible, inert and hidden from screen readers,
 * so the slot keeps its exact size, with the "Hired" note on top.
 */
function HiredCard({ name, nameLang, employee: e, dept, fx }: { name: string; nameLang: string | undefined;
  employee: Employee | undefined; dept: DeptKey; fx: EffectTable }) {
  const { t } = useT();
  // The new employee has the candidate's stats, which lay the hidden card out exactly as it was.
  const ghost: Candidate | null = e
    ? { candidateId: e.id, name: e.name, salary: e.salary, speed: e.speed, capacity: e.capacity, winRate: e.winRate,
        potential: e.potential }
    : null;
  return (
    <li className="cand is-hired">
      {e && ghost && (
        <div className="cand-ghost" aria-hidden="true" inert>
          <CandidateBody candidate={ghost} salary={salaryOf(fx, e)} dept={dept} nameLang={nameLang} onHire={() => {}} />
        </div>
      )}
      <div className="cand-hired">
        <span className="cand-avatar" aria-hidden="true" lang={nameLang}>
          {firstLetter(name)}
        </span>
        <p>{t('hire.slotHired', { name })}</p>
      </div>
    </li>
  );
}

function CandidateCard({ onFocus, ...props }: CandidateCardProps) {
  return (
    <li className="cand" onMouseEnter={onFocus} onFocus={onFocus}>
      <CandidateBody {...props} />
    </li>
  );
}

function CandidateBody({ candidate: c, salary, hotkey, dept, nameLang, guide, onHire }: Omit<CandidateCardProps, 'onFocus'>) {
  const { t, tn, money, lang } = useT();
  return (
    <>
      <span className="cand-avatar" aria-hidden="true" lang={nameLang}>
        {firstLetter(c.name)}
      </span>
      <h3>
        <PersonName name={c.name} lang={nameLang} />
      </h3>
      <dl className="stats" {...(guide ? guideAttr('candidateStats') : {})}>
        <Stat label={t('hire.speed')} value={t('hire.speedValue', { v: oneDecimal(lang, c.speed) })} fill={c.speed / PIP_MAX.speed} />
        <Stat
          label={t('hire.capacity')}
          value={tn('hire.capacityValue', c.capacity)}
          fill={c.capacity / PIP_MAX.capacity}
        />
        {dept === 'sales' && (
          <Stat
            label={t('hire.winRate')}
            value={t('hire.winRateValue', { pct: Math.round(c.winRate * 100) })}
            fill={c.winRate / PIP_MAX.winRate}
          />
        )}
        <PotentialStat potential={c.potential} dept={dept} />
      </dl>
      <span className="salary">{t('money.perMonth', { amount: money(salary) })}</span>
      <Tooltip text={hotkey ? t('hire.hire') : null} keys={hotkey ? [hotkey] : undefined} className="tip-block">
        <button type="button" className="btn" aria-keyshortcuts={hotkey} onClick={onHire}>
          {t('hire.hire')}
        </button>
      </Tooltip>
    </>
  );
}

/**
 * The candidate's potential as a stat row: five star places, the potential in gold, and no number. Hovering the
 * stars (a tap on a phone) says in words what they mean; a screen reader hears the first sentence as their name.
 */
function PotentialStat({ potential, dept }: { potential: number; dept: DeptKey }) {
  const { t } = useT();
  const sales = dept === 'sales';
  const key: MsgKey =
    potential === 1
      ? sales
        ? 'hire.starsTipSalesOne'
        : 'hire.starsTipOne'
      : sales
        ? 'hire.starsTipSales'
        : 'hire.starsTip';
  const words = t(key, { n: potential });
  return (
    <div className="stat stat-potential">
      <dt>{t('hire.potential')}</dt>
      <dd>
        <Tooltip text={words} tap>
          <Stars potential={potential} slots={5} label={firstSentence(words)} />
        </Tooltip>
      </dd>
    </div>
  );
}

/** The text up to its first full stop (English or Chinese), without the stop. */
function firstSentence(text: string): string {
  return text.split(/[.。]/)[0].trim();
}

function Stat({ label, value, fill }: { label: string; value: string; fill: number }) {
  const filled = Math.max(1, Math.min(5, Math.round(fill * 5)));
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>
        <span className="pips" aria-hidden="true">
          {Array.from({ length: 5 }, (_, i) => (
            <i key={i} className={i < filled ? 'on' : undefined} />
          ))}
        </span>
        <span className="stat-value">{value}</span>
      </dd>
    </div>
  );
}
