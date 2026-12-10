import './entry-scene.css'

export function EntryScene() {
  return (
    <div className="entry-scene" aria-hidden="true">
      <div className="entry-scene-diagram">
        <span className="entry-scene-branch entry-scene-branch--west">
          <span className="entry-scene-branch entry-scene-branch--west-tip" />
        </span>
        <span className="entry-scene-branch entry-scene-branch--east">
          <span className="entry-scene-branch entry-scene-branch--east-tip" />
        </span>
        <span className="entry-scene-branch entry-scene-branch--north" />
        <span className="entry-scene-branch entry-scene-branch--south" />
      </div>
    </div>
  )
}
