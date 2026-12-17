import { useEffect, useId, useRef } from 'react';
import { useT } from '../../i18n/I18nProvider';
import type { NewsCard } from '../../rules/types';
import { renderMsg } from '../format';
import { useBackdropDismiss } from '../useBackdropDismiss';
import { useModalKeys } from '../useModalKeys';
import { EventPicture } from './EventPicture';

/**
 * A card opened again from the news list or the map: the day its words are from, and where the event stands today,
 * in its news row's words (`eventNow`).
 */
export interface Reopened {
  day: number;
  detail: string | null;
  when: string | null;
}

export interface EventCardDialogProps {
  /** The card to show; null keeps the dialog closed. */
  card: Extract<NewsCard, { kind: 'event' }> | null;
  /**
   * Set for a card opened again: it adds the day to its News line and a Now line (none when there's nothing to say),
   * and never the tip.
   */
  reopened?: Reopened;
  /** "Pause for big moments": on, the card has stopped the clock; off, the game keeps running under it. */
  autoPause: boolean;
  /** Got it (or Escape): the caller puts the card away. */
  onGotIt: () => void;
  /** Called after the dialog closes when the element focused before it is gone. */
  onClosed?: () => void;
}

/**
 * A market event's card (§12): its headline, its picture, what happens and for how long, what it means for the
 * company now ("For you"), and for the first downturn of the run where to let staff go. One button, Got it. The
 * words are the ones the card was made with, so a card read late still makes sense. Queue, pause and focus work as
 * for a GoFreight launch card (`NewsCardDialog`). Opened again, it is the same card with the day it's from and a Now
 * line under For you.
 */
export function EventCardDialog({ card, reopened, autoPause, onGotIt, onClosed }: EventCardDialogProps) {
  const i18n = useT();
  const { t } = i18n;
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const open = card !== null;
  const before = useRef<HTMLElement | SVGElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (card) {
      if (!wasOpen.current) {
        const active = document.activeElement;
        // An SVG element too: a card opened from a sign on the map gives focus back to the sign.
        const focusable = (active instanceof HTMLElement && active !== document.body) || active instanceof SVGElement;
        before.current = focusable ? active : null;
      }
      wasOpen.current = true;
      dialogRef.current?.focus({ preventScroll: true });
    } else if (wasOpen.current) {
      wasOpen.current = false;
      const back = before.current;
      before.current = null;
      // A dialog that opened as this one closed (the year report, a launch card) has already taken focus.
      if (document.activeElement?.closest('[role="dialog"]')) return;
      if (back?.isConnected) back.focus({ preventScroll: true });
      else onClosed?.();
    }
  }, [card, onClosed]);

  useModalKeys(open, dialogRef, onGotIt);
  const backdrop = useBackdropDismiss(onGotIt);

  if (!card) return null;

  return (
    <div className="dialog-backdrop" {...backdrop}>
      <div ref={dialogRef} className="card small-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="ribbon">
          <div className="ribbon-text">
            <h2 id={titleId}>{renderMsg(i18n, card.head)}</h2>
          </div>
        </div>
        <EventPicture event={card.event} head={card.head.key} />
        <p className="launch-form">
          {t('card.form.news')}
          {reopened && ` · ${t('game.day', { day: reopened.day })}`}
        </p>
        <p className="launch-text">{renderMsg(i18n, card.body)}</p>
        <div className="launch-facts news-you">
          <b>{t('news.forYou')}</b>
          {renderMsg(i18n, card.you)}
        </div>
        {reopened && (reopened.detail || reopened.when) && (
          <div className="launch-facts news-you">
            <b>{t('card.now')}</b>
            {reopened.detail}
            {reopened.detail && reopened.when && ' · '}
            {reopened.when && <span className="is-left">{reopened.when}</span>}
          </div>
        )}
        {card.tip && !reopened && <p className="confirm-note">{t('news.letGoTip')}</p>}
        {!autoPause && <p className="launch-clock">{t('card.running')}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={onGotIt}>
            {t('guide.gotIt')}
          </button>
        </div>
      </div>
    </div>
  );
}
