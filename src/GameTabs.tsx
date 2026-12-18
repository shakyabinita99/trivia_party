/** Switch between the two games on the host setup screens. */
export default function GameTabs({ active }: { active: 'trivia' | 'feud' }) {
  return (
    <nav className="game-tabs" aria-label="Choose a game">
      <a href="/host" className={active === 'trivia' ? 'on' : ''} aria-current={active === 'trivia' ? 'page' : undefined}>
        <b>Trivia</b>
        <span>Everyone answers on their phone</span>
      </a>
      <a href="/feud" className={active === 'feud' ? 'on' : ''} aria-current={active === 'feud' ? 'page' : undefined}>
        <b>Top Answers</b>
        <span>Teams name the most popular answers</span>
      </a>
    </nav>
  );
}
