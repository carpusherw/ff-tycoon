import { memo, useId, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useT } from '../i18n/I18nProvider';
import type { MsgKey } from '../i18n';
import { B } from '../rules/balance';
import { customerName } from '../rules/chain';
import type { GuideTargetId } from '../rules/guidance';
import { isDueSoon } from '../rules/deadlines';
import { effectsOn, nextDayEffects, rollSizeOf, workloadOf, type EffectTable } from '../rules/effects';
import { daysLeft } from '../rules/eventStep';
import { overheadTag } from '../rules/overhead';
import { byUrgency } from '../rules/work';
import { DEPTS, type DeptKey, type GameState, type Task } from '../rules/types';
import { PORTS, type PortId } from '../rules/world';
import { DEPT_KEYS, fixedOne, renderMsg } from './format';
import { guideAttr } from './guide/GuideBubble';
import { DeptIcon, PersonIcon } from './Icons';
import { Combo, Kbd } from './Kbd';
import { signedPct, StaffRow } from './StaffRow';
import { Tooltip } from './Tooltip';
import { DeptUpgrades, type BuyUpgrade } from './Upgrades';
import { useDoubleActivate } from './useDoubleActivate';
import { hireKeys } from './useHotkeys';

/** A column draws at most this many task rows, the most urgent first; a line under them counts the rest. */
export const TASK_ROWS = 80;

const HINT_KEYS: Record<DeptKey, MsgKey> = {
  sales: 'dept.salesHint',
  ops: 'dept.opsHint',
  accounting: 'dept.accountingHint',
};

/** Department color tokens, handed to the column as custom properties. */
const deptVars = (dept: DeptKey) =>
  ({ '--dept': `var(--${dept})`, '--dept-soft': `var(--${dept}-soft)` }) as CSSProperties;

/** Why the last job ad (or letting someone go) was refused, shown under that department's header. */
export interface HireError {
  officeId: string;
  dept: DeptKey;
  reason: MsgKey;
}

export interface DepartmentBoardProps {
  state: GameState;
  /** The effects acting on the next played day (`nextDayEffects`), worked out once per state by the screen. */
  fx?: EffectTable;
  /** The office on screen: only its staff and tasks are shown. */
  officeId: string;
  /** Moves the owner to that department of the office on screen. */
  onWorkHere: (dept: DeptKey) => void;
  /** Posts a job ad for that department of the office on screen. */
  onHire: (dept: DeptKey) => void;
  /** Lets an employee of the office on screen go. */
  onLetGo: (employeeId: string) => void;
  /** Buys a department header item for the office on screen; without it the headers offer no upgrades. */
  onBuyUpgrade?: BuyUpgrade;
  /** On the phone: opens a department's upgrades as the screen's bottom sheet, instead of a popover. */
  onOpenDeptUpgrades?: (dept: DeptKey) => void;
  /** The headers' Upgrades buttons have just appeared: they carry the new dot. */
  upgradesFresh?: boolean;
  /** Called when any department's upgrades open. */
  onUpgradesSeen?: () => void;
  /** Opens the Software screen; with it the overhead tag is a button for it. Left out while Software is hidden. */
  onOpenSoftware?: () => void;
  hireError?: HireError | null;
  /** Each task list scrolls inside its column; otherwise the page around it scrolls. Tabs always scroll. */
  scrollTasks?: boolean;
  /** Three columns side by side (the laptop), or one department at a time behind tabs (the phone). */
  layout?: 'columns' | 'tabs';
  /** The phone's selected department tab, when the screen holds it; otherwise the board keeps its own. */
  deptTab?: DeptKey;
  onDeptTab?: (dept: DeptKey) => void;
}

/** A task card's title, and the tag before it on an agent's handling shipment, a local-charges bill or an incident. */
interface TaskText {
  label: string;
  tag: string | null;
  /** The tag's look: the agent's tint, the late red's for an incident, or the plain one. */
  tagKind: 'agent' | 'incident' | null;
}
/** Each task's card text, worked out once per render with lookup maps, so hundreds of tasks stay cheap. */
type TaskLabel = (task: Task) => TaskText;
/** What every column shares, worked out once per render. */
interface BoardShared {
  labelOf: TaskLabel;
  /** The effects the board shows: the next played day's. */
  table: EffectTable;
  /** A task's effective workload, which its progress is measured against. */
  workOf: (task: Task) => number;
  /** Candidates a job ad rolls now (the recruiter adds one). */
  rollSize: number;
  /** Days left of a carrier's cyberattack acting on the day on screen, the larger of two; null with none. */
  carrierDays: number | null;
}

/**
 * Days left of the cyberattack acting on the day on screen (`startDay ≤ day ≤ endDay`), counted as the ticker and the
 * map count an event's days: its length on its first day, 1 on its last. Two at once give the larger count.
 */
function carrierDaysLeft(state: GameState): number | null {
  let most: number | null = null;
  for (const ev of state.events?.live ?? []) {
    if (ev.event !== 'cyber' || state.day < ev.startDay || state.day > ev.endDay) continue;
    most = Math.max(most ?? 0, daysLeft(ev, state.day));
  }
  return most;
}

/** The office's staff and tasks in one department, and whether the owner works there. */
function deptOf(state: GameState, officeId: string, dept: DeptKey) {
  const staff = state.employees.filter((e) => e.officeId === officeId && e.dept === dept);
  const tasks = state.tasks.filter((task) => task.officeId === officeId && task.dept === dept);
  const late = tasks.filter((task) => task.deadline < state.day).length;
  return { staff, tasks, late, ownerHere: staff.some((e) => e.isOwner) };
}

export function DepartmentBoard(props: DepartmentBoardProps) {
  const { state, layout = 'columns' } = props;
  const i18n = useT();
  const { t, money } = i18n;
  const labelOf = useMemo<TaskLabel>(() => {
    const shipmentById = new Map(state.shipments.map((sh) => [sh.id, sh]));
    const customerById = new Map(state.customers.map((c) => [c.id, c.name]));
    const city = (portId: string | undefined) => (portId && portId in PORTS ? t(PORTS[portId as PortId].cityKey) : '');
    return (task) => {
      const sh = shipmentById.get(task.shipmentId);
      // A sale's customer from the map; an agent's handling shipment is named for its agent.
      const customer = !sh ? '' : sh.kind === 'sale' ? (customerById.get(sh.customerId ?? '') ?? '') : customerName(state, sh);
      // An incident is named for its event: the headline as the card read it, then the customer.
      if (task.kind === 'incident') {
        const what = task.what ? renderMsg(i18n, task.what) : '';
        return { label: t('task.incident', { what, customer }), tag: t('task.incidentTag'), tagKind: 'incident' };
      }
      const label = t(`task.${task.kind}`, { customer, from: city(sh?.fromPortId), to: city(sh?.toPortId) });
      const amount = sh ? money(sh.localCharges) : '';
      if (sh && task.kind === 'charges') return { label, tag: t('task.chargesTag', { amount }), tagKind: null };
      if (sh?.kind === 'handling') return { label, tag: t('task.agentTag', { amount }), tagKind: 'agent' };
      return { label, tag: null, tagKind: null };
    };
  }, [state, i18n, t, money]);
  const table = useMemo(() => props.fx ?? nextDayEffects(state), [props.fx, state]);
  const workOf = useMemo(() => {
    const shipmentById = new Map(state.shipments.map((sh) => [sh.id, sh]));
    return (task: Task) => workloadOf(table, task, shipmentById.get(task.shipmentId));
  }, [state, table]);
  const shared: BoardShared = { labelOf, table, workOf, rollSize: rollSizeOf(table), carrierDays: carrierDaysLeft(state) };
  if (layout === 'tabs') return <DeptTabs {...props} {...shared} />;
  return (
    <div className="depts" {...guideAttr('departments')}>
      {DEPTS.map((dept) => (
        <DeptColumn key={dept} dept={dept} {...props} {...shared} />
      ))}
    </div>
  );
}

/**
 * The phone board: a tab per department (name, staff count, task count, late count when there are late tasks) and
 * the chosen department's column below. It opens on the owner's department and then stays where the
 * player put it, even when the owner moves.
 */
function DeptTabs(props: BoardShared & DepartmentBoardProps) {
  const { state, officeId, onWorkHere, deptTab, onDeptTab } = props;
  const { t } = useT();
  const [ownSelected, setOwnSelected] = useState<DeptKey>(
    () => state.employees.find((e) => e.isOwner)?.dept ?? DEPTS[0],
  );
  const selected = deptTab ?? ownSelected;
  const setSelected = onDeptTab ?? setOwnSelected;
  const base = useId();
  const tabId = (dept: DeptKey) => `${base}-tab-${dept}`;
  const panelId = `${base}-panel`;

  const onKeyDown = (e: KeyboardEvent) => {
    const i = DEPTS.indexOf(selected);
    const next =
      e.key === 'ArrowRight' ? DEPTS[(i + 1) % DEPTS.length]
      : e.key === 'ArrowLeft' ? DEPTS[(i - 1 + DEPTS.length) % DEPTS.length]
      : e.key === 'Home' ? DEPTS[0]
      : e.key === 'End' ? DEPTS[DEPTS.length - 1]
      : null;
    if (!next) return;
    e.preventDefault();
    setSelected(next);
    document.getElementById(tabId(next))?.focus();
  };

  return (
    <>
      <div className="dept-tabs" role="tablist" aria-label={t('dept.tabsLabel')} onKeyDown={onKeyDown} {...guideAttr('departments')}>
        {DEPTS.map((dept) => (
          <DeptTab
            key={dept}
            dept={dept}
            state={state}
            officeId={officeId}
            id={tabId(dept)}
            panelId={panelId}
            selected={dept === selected}
            onSelect={() => setSelected(dept)}
            onWorkHere={onWorkHere}
          />
        ))}
      </div>
      <div className="depts dept-tab-panel" role="tabpanel" id={panelId} aria-labelledby={tabId(selected)}>
        <DeptColumn {...props} dept={selected} scrollTasks />
      </div>
    </>
  );
}

/** The phone's department tabs a guide bubble can point at (tour step 3: where Work here is). */
const GUIDE_TABS: Partial<Record<DeptKey, GuideTargetId>> = { ops: 'deptTabOps', accounting: 'deptTabAccounting' };

/** One department tab. A double-click or double-tap also moves the owner there. */
function DeptTab({
  dept,
  state,
  officeId,
  id,
  panelId,
  selected,
  onSelect,
  onWorkHere,
}: {
  dept: DeptKey;
  state: GameState;
  officeId: string;
  id: string;
  panelId: string;
  selected: boolean;
  onSelect: () => void;
  onWorkHere: (dept: DeptKey) => void;
}) {
  const { t, tn } = useT();
  const { tasks, late, ownerHere, staff: people } = deptOf(state, officeId, dept);
  const staff = people.length;
  const double = useDoubleActivate(() => {
    if (!ownerHere) onWorkHere(dept);
  });
  return (
    <button
      id={id}
      type="button"
      role="tab"
      className="dept-tab"
      style={deptVars(dept)}
      aria-selected={selected}
      aria-controls={selected ? panelId : undefined}
      tabIndex={selected ? 0 : -1}
      {...(GUIDE_TABS[dept] ? guideAttr(GUIDE_TABS[dept]) : {})}
      onMouseDown={double.onMouseDown}
      onClick={(e) => {
        onSelect();
        double.onClick(e);
      }}
    >
      <span className="dept-tab-head">
        <span className="dept-tab-name">{t(DEPT_KEYS[dept])}</span>
        <span className="dept-tab-staff">
          <PersonIcon />
          <span className="num" aria-hidden="true">
            {staff}
          </span>
          <span className="sr-only">{tn('dept.tabStaff', staff)}</span>
        </span>
      </span>
      <span className="dept-tab-counts">
        <span className="num">{tn('dept.tabTasks', tasks.length)}</span>
        {late > 0 && <span className="dept-tab-late num">{tn('dept.late', late)}</span>}
      </span>
    </button>
  );
}

function DeptColumn({
  dept,
  state,
  officeId,
  onWorkHere,
  onHire,
  onLetGo,
  onBuyUpgrade,
  onOpenDeptUpgrades,
  upgradesFresh,
  onUpgradesSeen,
  onOpenSoftware,
  hireError,
  scrollTasks,
  layout = 'columns',
  labelOf,
  table,
  workOf,
  rollSize,
  carrierDays,
}: { dept: DeptKey } & BoardShared & DepartmentBoardProps) {
  const { t, tn, tx, money } = useT();
  const { staff, tasks, late, ownerHere } = deptOf(state, officeId, dept);
  // Spreadsheet overhead (the whole office) and a cut-over (this department), in plain words under the tools row.
  const overhead = overheadTag(table, officeId);
  const cutovers = effectsOn(table, 'speed', { officeId, dept }).filter((e) => e.source.kind === 'cutover');
  // A carrier's cyberattack stalls every office's bookings (Operations' tasks), so only Operations carries its tag.
  const carrierDown = dept === 'ops' ? carrierDays : null;
  // The most urgent tasks are drawn, then one line counts the rest; the header and the late badge count them all.
  tasks.sort(byUrgency);
  const drawn = tasks.slice(0, TASK_ROWS);
  const more = tasks.length - drawn.length;
  const headingId = `dept-${dept}`;
  const shift = hireKeys(dept);
  // A double-click or double-tap anywhere in the column (but on its buttons) moves the owner here too:
  // one gesture on a phone. Where the owner already is it does nothing, as their open tasks would go back.
  const double = useDoubleActivate(
    () => {
      if (!ownerHere) onWorkHere(dept);
    },
    { ignoreControls: true },
  );

  return (
    <section className="card dept" style={deptVars(dept)} aria-labelledby={headingId} {...double}>
      <div className="dept-head">
        <span className="dept-badge">
          <DeptIcon dept={dept} />
        </span>
        <div className="dept-name">
          <h2 id={headingId}>{t(DEPT_KEYS[dept])}</h2>
          <small>{t(HINT_KEYS[dept])}</small>
        </div>
        <span className="dept-queue">
          <b className="num">{tasks.length}</b>
          {tn('dept.inQueue', tasks.length)}
        </span>
        {/* The tools row: the late badge on the left; Upgrades and Hire, one group pushed to the row's right end
            with Hire last, so Hire stays put whatever is on its left. Shift and the department's letter post for it;
            H (where the owner works) is told in the text, so the tooltip stays the same when the owner moves. */}
        <div className="dept-tools">
          {late > 0 && <span className="dept-late num">{tn('dept.late', late)}</span>}
          <span className="dept-act">
            {onBuyUpgrade && (
              <DeptUpgrades
                state={state}
                officeId={officeId}
                dept={dept}
                onOpenSheet={layout === 'tabs' ? onOpenDeptUpgrades : undefined}
                onBuy={onBuyUpgrade}
                fresh={upgradesFresh}
                onSeen={onUpgradesSeen}
                // The note points at one button, as drawn: the first column's, or on the phone the one on screen.
                guided={layout === 'tabs' || dept === DEPTS[0]}
              />
            )}
            <Tooltip
              text={tn('hire.tip', rollSize, { dept: t(DEPT_KEYS[dept]) })}
              keysLabel={tx('side.hireKeys', { shift: <Combo keys={shift} />, h: <Kbd k="H" /> })}
              className="dept-hire"
            >
              <button
                type="button"
                className="btn btn-small"
                // An open session would be charged again and replaced, so no second job ad while one is open.
                disabled={state.hiring !== null}
                data-hire-dept={dept}
                {...(ownerHere ? guideAttr('hire') : {})}
                aria-keyshortcuts={shift.join('+')}
                onClick={() => onHire(dept)}
              >
                {t('hire.button', { cost: money(B.hiring.jobAdCost) })}
              </button>
            </Tooltip>
          </span>
        </div>
        {(overhead !== null || cutovers.length > 0 || carrierDown !== null) && (
          <div className="dept-extras">
            {overhead !== null && <OverheadTag pct={Math.round(overhead * 100)} onOpenSoftware={onOpenSoftware} />}
            {cutovers.map((e, i) => (
              <span key={i} className="fx-tag is-cutover">
                {/* Days left: from the next played day (the table's) through the cut-over's last one. */}
                {t('dept.cutoverTag', { pct: signedPct(e.amount), n: (e.untilDay ?? table.day) - table.day + 1 })}
              </span>
            ))}
            {carrierDown !== null && (
              <span className="fx-tag is-carrier">{t('dept.carrierDownTag', { n: carrierDown })}</span>
            )}
          </div>
        )}
        {hireError?.officeId === officeId && hireError.dept === dept && (
          <p className="error dept-error" role="alert">
            {t(hireError.reason)}
          </p>
        )}
      </div>

      <StaffRow
        staff={staff}
        state={state}
        fx={table}
        title={t(DEPT_KEYS[dept])}
        dept={dept}
        onWorkHere={onWorkHere}
        onLetGo={onLetGo}
      />

      {/* A scrolling list takes focus (tabIndex 0) so the keyboard can scroll it. */}
      <div
        className={scrollTasks ? 'dept-tasks scroll' : 'dept-tasks'}
        role={scrollTasks ? 'region' : undefined}
        aria-label={scrollTasks ? t('dept.tasks', { dept: t(DEPT_KEYS[dept]) }) : undefined}
        tabIndex={scrollTasks ? 0 : undefined}
      >
        <ul className="tasks">
          {drawn.map((task) => (
            <TaskCard
              key={task.id}
              {...labelOf(task)}
              daysLeft={task.deadline - state.day}
              dueSoon={isDueSoon(task, state.day)}
              progress={task.progress}
              workload={workOf(task)}
              waiting={task.assigneeId === null}
              held={carrierDays !== null && task.kind === 'booking'}
            />
          ))}
        </ul>
        {more > 0 && <p className="tasks-more num">{tn('dept.moreTasks', more)}</p>}
      </div>
    </section>
  );
}

/**
 * The spreadsheet overhead tag. With Software on screen it's a button that opens it, its tooltip saying what the
 * overhead is and that any FMS ends it; while Software is hidden it stays a plain tag.
 */
function OverheadTag({ pct, onOpenSoftware }: { pct: number; onOpenSoftware?: () => void }) {
  const { t } = useT();
  const text = t('dept.overheadTag', { pct });
  if (!onOpenSoftware) return <span className="fx-tag is-overhead">{text}</span>;
  return (
    <Tooltip text={t('dept.overheadTip', { pct })}>
      <button type="button" className="fx-tag is-overhead is-action" onClick={onOpenSoftware}>
        {text}
      </button>
    </Tooltip>
  );
}

interface TaskCardProps extends TaskText {
  daysLeft: number;
  /** Measured against the task's own deadline window (see `isDueSoon`). */
  dueSoon: boolean;
  progress: number;
  workload: number;
  waiting: boolean;
  /** A booking during a carrier's cyberattack, on the same days as the tag: it waits, and its deadline moves with the days. */
  held: boolean;
}

/** Plain-value props, so a card whose task didn't change skips re-rendering. */
const TaskCard = memo(function TaskCard({
  label,
  tag,
  tagKind,
  daysLeft,
  dueSoon: hot,
  progress: done,
  workload,
  waiting,
  held,
}: TaskCardProps) {
  const { t, lang } = useT();
  const due = daysLeft < 0 ? t('task.overdue') : hot ? t('task.dueSoon') : t('task.dueIn', { n: daysLeft });
  // Progress is rounded down so a nearly finished task never reads as done; both figures always have
  // one decimal, so 0.0 → 0.1 → 1.0 never changes the number of characters.
  const progress = fixedOne(lang, Math.floor(done * 10) / 10);
  const pct = Math.min(100, (100 * done) / workload);

  // A held booking has a look of its own instead of the waiting one, and says so to a screen reader.
  const classes = ['task', hot && 'is-hot', waiting && !held && 'is-waiting', held && 'is-held'].filter(Boolean).join(' ');
  return (
    <li className={classes}>
      <div className="task-title">
        {tag && <span className={tagKind ? `task-tag is-${tagKind}` : 'task-tag'}>{tag}</span>}
        {label}
      </div>
      {held && <span className="sr-only">{t('task.held')}</span>}
      <div className="task-meta">
        <span className="bar" aria-hidden="true">
          <i style={{ width: `${Math.max(4, pct)}%` }} />
        </span>
        <span className="task-progress num num-progress">{`${progress} / ${fixedOne(lang, workload)}`}</span>
        <span className={hot ? 'due num is-due' : 'due num'}>{due}</span>
      </div>
    </li>
  );
});
