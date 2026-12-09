# Issue tracker: GitHub

Issues live in this repo's GitHub Issues (`jspi-fu/dsh-writing-desk`). Use the `gh` CLI from inside the clone.

- Create: `gh issue create --title "..." --body "..."`. Body: symptom, location, expected behavior, and a checkable acceptance condition.
- Read: `gh issue view <n> --json number,title,body,labels,comments`.
- List: `gh issue list --state open --json number,title,labels`.
- Labels in use: `gh label list`.
- Close: post the explanation with `gh issue comment <n> --body "..."`, then `gh issue close <n>`. On an already-closed issue `gh issue close --comment` drops the comment and still exits 0.
- External PRs are not a request surface.
- In a fork, `gh` can default to the upstream parent: check `gh repo view --json nameWithOwner` before the first create of a session.