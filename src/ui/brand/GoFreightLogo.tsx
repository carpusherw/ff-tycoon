import { useT } from '../../i18n/I18nProvider';
import logoUrl from './gofreight-logo.svg';
import logoWhiteUrl from './gofreight-logo-white.svg';
import markUrl from './gofreight-mark.svg';

/**
 * GoFreight's logo and mark, as downloaded from the company's website (design §3, GoFreight's logo). Every spot that
 * shows them uses these two components, so a new file from marketing replaces the file in this folder and nothing else.
 */

interface LogoProps {
  /** The text right beside the logo already says GoFreight, so a screen reader skips the logo. */
  decorative?: boolean;
  className?: string;
}

/**
 * The full logo. The colour file sits on the light theme's panels; the all-white file on the dark theme's, as
 * styles.css picks by the theme. A screen reader meets one image named GoFreight, or nothing when decorative.
 */
export function GoFreightLogo({ decorative = false, className }: LogoProps) {
  const { t } = useT();
  const a11y = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': t('brand.gofreight') };
  return (
    <span className={className ? `gf-logo ${className}` : 'gf-logo'} {...a11y}>
      <img className="gf-logo-for-light" src={logoUrl} alt="" width={152} height={40} />
      <img className="gf-logo-for-dark" src={logoWhiteUrl} alt="" width={153} height={40} />
    </span>
  );
}

/** The mark alone. On the dark theme and the green ribbon it sits on a small light chip, so its navy centre shows. */
export function GoFreightMark({ decorative = false, className }: LogoProps) {
  const { t } = useT();
  return (
    <img
      className={className ? `gf-mark ${className}` : 'gf-mark'}
      src={markUrl}
      alt={decorative ? '' : t('brand.gofreight')}
      width={35}
      height={40}
    />
  );
}
