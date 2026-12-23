import kit

from harness import Drive

DRIVE = Drive(__file__)
RENAMED = """async ([change, name]) => {
  const ws = window.ordenApp.workspace
  const made = await ws.addSpace(name)
  await ws.loadTree()
  await ws.noteFrom('# Letter\\n\\nthe words\\n', made.root)
  await ws.loadTree()
  const at = made.root + '/Letter.md'
  await (change === 'delete' ? ws.remove(at, false) : ws.rename(at, 'Other.md'))
  await ws.renameSpace(made.id, name + ' renamed')
  await ws.undoFileAction()
  await ws.writesSettled()
  await ws.loadSpaces()
  await ws.loadTree()
  const notes = {}
  for (const note of ws.notes) notes[note.path] = await ws.noteText(note.path)
  return { notes, spaces: ws.spaces.map((one) => one.name).filter((one) => one.startsWith(name)) }
}"""


@DRIVE.part(**kit.DESK)
def lands_in_the_renamed_space(page) -> None:
    for change, name in (("delete", "Home"), ("rename", "Work")):
        got = page.evaluate(RENAMED, [change, name])
        DRIVE.check(got["spaces"] == [f"{name} renamed"], f"undoing a {change} left the spaces {got['spaces']}")
        words = got["notes"].get(f"/{name} renamed/Letter.md", "")
        DRIVE.check("the words" in words, f"undoing a {change} did not bring the note back: {got['notes']}")


@DRIVE.part(**kit.DESK)
def beside_a_note_of_the_folders_name(page) -> None:
    left = page.evaluate(
        """async () => {
          const ws = window.ordenApp.workspace
          const root = ws.activeSpace.root
          for (const [words, folder] of [['# A\\n\\nouter\\n', root], ['# B\\n\\ninner\\n', root + '/A']]) {
            await ws.noteFrom(words, folder)
            await ws.loadTree()
          }
          const inner = ws.notes.find((one) => one.name === 'B.md').path
          await ws.removeMany([inner])
          await ws.loadTree()
          return ws.notes.map((one) => one.name)
        }"""
    )
    DRIVE.check("A.md" in left and "B.md" not in left, f"deleting B in the folder A left {left}")


raise SystemExit(DRIVE.play("undo finds its space after a rename"))
