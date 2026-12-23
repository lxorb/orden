from __future__ import annotations
import ast
import pathlib
import sys
from typing import Iterator

def top(node: ast.AST) -> Iterator[str]:
    for one in ast.iter_child_nodes(node):
        if isinstance(one, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            yield one.name
        elif isinstance(one, ast.alias):
            yield one.asname or one.name.split(".")[0]
        elif isinstance(one, ast.Name) and isinstance(one.ctx, ast.Store):
            yield one.id
        else:
            yield from top(one)
class File:
    def __init__(self, path: pathlib.Path) -> None:
        self.path, tree = path, ast.parse(path.read_text(encoding="utf-8"), str(path))
        self.nodes = [one for one in ast.walk(tree) if isinstance(one, (ast.Attribute, ast.Call, ast.Assign, ast.Import, ast.ImportFrom, ast.Global))]
        self.names = {*top(tree), *(name for one in self.nodes if isinstance(one, ast.Global) for name in one.names)}
        self.near: dict[str, File] = {}
        self.lenders: dict[str, File] = {}
    def lender(self, node: ast.AST) -> File | None:
        if isinstance(node, ast.Name):
            return self.lenders.get(node.id)
        if isinstance(node, ast.Attribute):
            through = self.lender(node.value)
            return through and through.lenders.get(node.attr)
        return self.near.get(ast.literal_eval(node.args[0])) if borrows(node) else None
    def borrow(self) -> None:
        for node in self.nodes:
            if isinstance(node, ast.Import):
                self.lenders.update({one.asname or one.name: self.near[one.name] for one in node.names if one.name in self.near})
            elif isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name) and (found := self.lender(node.value)):
                self.lenders[node.targets[0].id] = found
    def wrong(self) -> Iterator[str]:
        for node in self.nodes:
            asked, found = [], None
            if isinstance(node, ast.Attribute):
                asked, found = [node.attr], self.lender(node.value)
            elif isinstance(node, ast.ImportFrom):
                asked, found = [one.name for one in node.names], self.near.get(node.module or "")
            for name in asked:
                if found and name not in found.names and not name.startswith("__"):
                    yield f"{self.path}:{node.lineno}: {found.path.name} has no {name}"
            if "spec_from_file_location" in asked or borrows(node) and not self.lender(node):
                yield f'{self.path}:{node.lineno}: borrow a file here with importlib.import_module("its-name")'
def borrows(node: ast.AST) -> bool:
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "import_module"
folders = [{path.stem: File(path) for path in sorted(pathlib.Path(one).glob("*.py"))} for one in sys.argv[1:]]
files = [file for own in folders for file in own.values()]
for own in folders:
    for file in own.values():
        file.near = {**folders[0], **own}
        file.borrow()
wrong = [one for file in files for one in file.wrong()]
print("\n".join(wrong))
sys.exit(1 if wrong else 0)
