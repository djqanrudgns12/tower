"""공유 색인(src/game/r6/monsters3d.json)에서 내 개체 항목만 담아 커밋한다.

여러 작업자가 같은 색인에 패킹하므로 `git commit --only -- 색인`을 그대로 쓰면 남의 미커밋 항목이 섞인다.
색인 잠금(pack.py와 같은 .lock)을 잡고, HEAD 색인 + 내 접두어 항목으로 잠시 바꿔 커밋한 뒤 원래 색인으로 되돌린다.

    python tools/r6/monsters3d/commit_index.py <접두어,접두어> "<커밋 메시지>" <함께 커밋할 경로>...
    예) python tools/r6/monsters3d/commit_index.py stone-,insect- "feat(r6): ..." tools/r6/monsters3d/stone.py public/assets/r6/monsters3d/stone

함께 커밋할 새 파일은 먼저 `git add <경로>`로 올려 둔다(이 도구는 `git commit --only`를 쓴다).
"""
import fcntl
import json
import subprocess
import sys
from pathlib import Path

INDEX = Path("src/game/r6/monsters3d.json")


def main() -> int:
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    prefixes = tuple(p for p in sys.argv[1].split(",") if p)
    message, paths = sys.argv[2], sys.argv[3:]
    with open(INDEX.with_suffix(".lock"), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        full = INDEX.read_text()
        shown = subprocess.run(["git", "show", f"HEAD:{INDEX}"], capture_output=True, text=True)
        head = json.loads(shown.stdout) if shown.returncode == 0 else {"version": 1, "entities": {}}
        for key, value in json.loads(full)["entities"].items():
            if key.startswith(prefixes):
                head["entities"][key] = value
        head["entities"] = dict(sorted(head["entities"].items()))
        INDEX.write_text(json.dumps(head, ensure_ascii=False, indent=1) + "\n")
        try:
            result = subprocess.run(["git", "commit", "-q", "--only", "-m", message, "--", str(INDEX), *paths])
        finally:
            INDEX.write_text(full)
    return result.returncode


if __name__ == "__main__":
    sys.exit(main())
