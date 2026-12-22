import { useEffect, useId, useRef } from 'react';
import { listOf, type MsgKey } from '../i18n';
import { useT } from '../i18n/I18nProvider';
import { B } from '../rules/balance';
import { CATEGORY_OF, PRODUCTS, type GoFreightId } from '../rules/catalog';
import type { GameState, NewsCard } from '../rules/types';
import { GoFreightMark } from './brand/GoFreightLogo';
import { renderMsg } from './format';
import { priceNow, productGoodKey, productParams } from './SoftwareDialog';
import { useBackdropDismiss } from './useBackdropDismiss';
import { useModalKeys } from './useModalKeys';

const FORM_KEYS: Record<Extract<NewsCard, { kind: 'launch' }>['form'], MsgKey> = {
  news: 'card.form.news',
  agent: 'card.form.agent',
  customer: 'card.form.customer',
  tradeShow: 'card.form.tradeShow',
};

export interface NewsCardDialogProps {
  state: GameState;
  /** The card to show; null keeps the dialog closed. A note is the guide bubble's; an event card, EventCardDialog's. */
  card: Extract<NewsCard, { kind: 'launch' | 'away' }> | null;
  /** "Pause for big moments": on, the card has stopped the clock; off, the game keeps running under it. */
  autoPause: boolean;
  /** See software: the caller puts the card away and opens the software screen. */
  onSee: () => void;
  /** Later (or Escape): the caller puts the card away. */
  onLater: () => void;
  /** Called after the dialog closes when the element focused before it is gone. */
  onClosed?: () => void;
}

/** A GoFreight launch card or the "While you were away" card, with See software and Later. */
export function NewsCardDialog({ state, card, autoPause, onSee, onLater, onClosed }: NewsCardDialogProps) {
  const i18n = useT();
  const { t, money, lang } = i18n;
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const open = card !== null;
  const before = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (card) {
      if (!wasOpen.current) {
        const active = document.activeElement;
        before.current = active instanceof HTMLElement && active !== document.body ? active : null;
      }
      wasOpen.current = true;
      dialogRef.current?.focus();
    } else if (wasOpen.current) {
      wasOpen.current = false;
      const back = before.current;
      before.current = null;
      // A dialog that opened as this one closed (the software screen, the year report) has already taken focus.
      if (document.activeElement?.closest('[role="dialog"]')) return;
      if (back?.isConnected) back.focus({ preventScroll: true });
      else onClosed?.();
    }
  }, [card, onClosed]);

  useModalKeys(open, dialogRef, onLater);
  const backdrop = useBackdropDismiss(onLater);

  if (!card) return null;

  /** What a product does and costs, in one line. */
  const facts = (id: GoFreightId) =>
    `${t(productGoodKey(id), productParams(id))} · ${t('software.perShipment', { price: money(priceNow(state, id)) })}`;

  return (
    <div className="dialog-backdrop" {...backdrop}>
      <div ref={dialogRef} className="card small-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="ribbon">
          {/* A launch card's title names the GoFreight product; the away card's doesn't. */}
          <GoFreightMark decorative={card.kind === 'launch'} className="ribbon-mark" />
          <div className="ribbon-text">
            <h2 id={titleId}>
              {card.kind === 'launch' ? t('card.launchTitle', { product: PRODUCTS[card.productId].name }) : t('card.awayTitle')}
            </h2>
          </div>
        </div>
        {card.kind === 'launch' ? (
          <>
            <p className="launch-form">{t(FORM_KEYS[card.form])}</p>
            <p className="launch-text">{renderMsg(i18n, { key: `card.${card.form}.${card.productId}`, params: card.params })}</p>
            <p className="launch-facts">{facts(card.productId)}</p>
          </>
        ) : (
          <>
            <p className="launch-text">
              {t('card.away', { products: listOf(lang, card.productIds.map((id) => CATEGORY_OF[id].toUpperCase())) })}
            </p>
            <ul className="confirm-list">
              {card.productIds.map((id) => (
                <li key={id}>
                  <b>{PRODUCTS[id].name}</b>: {facts(id)}
                </li>
              ))}
            </ul>
            <p className="confirm-note">{t('card.awayNote', { days: B.overhead.rampDays })}</p>
          </>
        )}
        {!autoPause && <p className="launch-clock">{t('card.running')}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn btn-soft" onClick={onLater}>
            {t('card.later')}
          </button>
          <button type="button" className="btn" onClick={onSee}>
            {t('card.see')}
          </button>
        </div>
      </div>
    </div>
  );
}
