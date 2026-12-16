import { countedTiles, scoreTiles, spell, type Play, type Tile } from "./wordbook"

const marks = { plain: "", gold: "×2", gray: "0" }

export function tileName(tile: Tile) {
  const points = scoreTiles([tile])
  const kind = tile.kind === "plain" ? "" : `${tile.kind}, `
  return `${tile.letter}, ${kind}${points} ${points === 1 ? "point" : "points"}`
}

export function Face({ tile, hidden, counted }: { tile: Tile; hidden?: boolean; counted?: number }) {
  return <span className="book-tile" data-kind={hidden ? "plain" : tile.kind} aria-hidden="true">
    <b>
      {counted !== undefined && <span className="book-counted" style={{ clipPath: `inset(0 ${100 - counted * 100}% 0 0)` }}/>}
      {!hidden && <>{tile.letter}<i>{marks[tile.kind]}</i></>}
    </b>
  </span>
}

export function Word({ tiles, ticks = null }: { tiles: Tile[]; ticks?: number | null }) {
  const counted = ticks === null ? [] : countedTiles(tiles, ticks)
  return <span className="book-word" role="img" aria-label={spell(tiles)}>
    {tiles.map((tile, index) => <Face key={tile.id} tile={tile} counted={counted[index]}/>)}
  </span>
}

export function Played({ play, ticks = null }: { play: Play | null; ticks?: number | null }) {
  if (!play) return <span className="book-miss">No word</span>
  const points = ticks === null ? play.score : Math.min(play.score, ticks)
  return <span className="book-play">
    <Word tiles={play.tiles} ticks={ticks}/>
    <span key={points} className="book-points">{points}<span className="sr-only"> points</span></span>
  </span>
}

export function History({ plays }: { plays: (Play | null)[] }) {
  return <ol className="book-history" tabIndex={0} aria-label="Words so far, newest first" reversed>
    {plays.map((play, index) => <li key={index}>
      <small aria-label={`Turn ${index + 1}`}>{index + 1}</small>
      <Played play={play}/>
    </li>).reverse()}
  </ol>
}

const gold = 9
const gray = 2
const tiles = "SBELTAORONIKGEMD".split("").map((letter, id): Tile => {
  if (id === gold) return { id, letter, kind: "gold" }
  if (id === gray) return { id, letter, kind: "gray" }
  return { id, letter, kind: "plain" }
})
const book = [1, 6, 8, 11]

export function BookPreview() {
  return <div className="preview book-preview" aria-hidden="true">
    <Word tiles={book.map(cell => tiles[cell])}/>
    <div className="board">
      <div className="tiles">
        {tiles.map(tile => book.includes(tile.id) ? <span key={tile.id} className="book-socket"/> : <Face key={tile.id} tile={tile}/>)}
      </div>
    </div>
  </div>
}
