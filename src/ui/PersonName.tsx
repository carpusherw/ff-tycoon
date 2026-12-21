/**
 * A person's name where it stands on its own (a card's heading): a run isolated from the text around it, so a
 * right-to-left name can't pull a neighbour to its side, in the language its office's country writes names in (`lang`,
 * see `nameLangOf`), so it is drawn with that writing's letterforms whatever the game's language.
 */
export function PersonName({ name, lang }: { name: string; lang: string | undefined }) {
  return <bdi lang={lang}>{name}</bdi>;
}
