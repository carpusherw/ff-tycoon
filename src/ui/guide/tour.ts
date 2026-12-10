import type { MsgKey } from '../../i18n';
import type { GuideTargetId } from '../../rules/guidance';

/** The opening tour's steps (§16), in order: the map first, the clock last. */
export type TourStepId = 'map' | 'departments' | 'owner' | 'hire' | 'shortcuts' | 'clock';

/**
 * One step: what it outlines (the first target anchors the arrow) and its text. `touchTextKey` is the wording for a
 * touch-only device (tap, no keys); `narrowTargets` replaces `targets` on the phone layout.
 */
export interface TourStep {
  id: TourStepId;
  targets: readonly GuideTargetId[];
  textKey: MsgKey;
  touchTextKey?: MsgKey;
  narrowTargets?: readonly GuideTargetId[];
}

export const TOUR_STEPS: readonly TourStep[] = [
  { id: 'map', targets: ['map', 'agentPin'], textKey: 'guide.tour.map', touchTextKey: 'guide.tour.map.touch' },
  { id: 'departments', targets: ['departments'], textKey: 'guide.tour.departments' },
  {
    id: 'owner',
    targets: ['ownerChip', 'workHere'],
    textKey: 'guide.tour.owner',
    touchTextKey: 'guide.tour.owner.touch',
    // On the phone Work here sits on the other departments' tabs, so those tabs are outlined with the chip.
    narrowTargets: ['ownerChip', 'deptTabOps', 'deptTabAccounting'],
  },
  { id: 'hire', targets: ['hire'], textKey: 'guide.tour.hire' },
  { id: 'shortcuts', targets: ['shortcuts'], textKey: 'guide.tour.shortcuts' },
  { id: 'clock', targets: ['speed'], textKey: 'guide.tour.clock', touchTextKey: 'guide.tour.clock.touch' },
];

/** The steps a device gets: a touch-only one has no keyboard, so it skips the shortcuts step. */
export function tourSteps(touchOnly: boolean): readonly TourStep[] {
  return touchOnly ? TOUR_STEPS.filter((s) => s.id !== 'shortcuts') : TOUR_STEPS;
}
