import { useT } from '../../i18n/I18nProvider';

/**
 * The "new" dot on a button that has just appeared, until it's opened once: red, the late badge's color, at the
 * button's top right corner (the button takes `has-dot`). Screen readers hear "New".
 */
export function NewDot({ id }: { id?: string }) {
  const { t } = useT();
  return (
    <>
      <span className="new-dot" aria-hidden="true" />
      <span id={id} className="sr-only">
        {t('guide.new')}
      </span>
    </>
  );
}
