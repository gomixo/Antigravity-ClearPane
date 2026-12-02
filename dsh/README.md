# ClearPane for DeepSeek Harness

ClearPane registers an alternative Markdown renderer for the DSH right-hand document preview. It supports the existing ClearPane reading features, selection quotes, editable pending comments, and one batch submission to the current DSH session.

## Build

From the repository root:

```sh
npm run build:dsh
```

The generated `dsh/client.js` is self-contained except for React, which DSH supplies. No CDN, local HTTP service, MCP server, or install script is used.

## Install

Open **Plugins → Add plugin** in DSH and select this `dsh/` directory. The bundle targets the DSH 0.2.2-rc.5 extension APIs.

## Use

1. Open a `.md` or `.markdown` file in the DSH right sidebar and choose **ClearPane** as the viewer.
2. Select text and choose the floating **评论选区** button beside the selection (or the toolbar button), then add a comment. This does not run the Agent.
3. Open **待发送** to edit, remove, clear, or add a shared instruction.
4. Choose **统一发送** to submit one message to the current DSH session.

The reader renders on a paper surface with the original ClearPane palette. The toolbar **⚙** menu adjusts font size (14–22px), line height (1.4–2.2), and the color mode (follow host, light, or dark); these typography settings persist in this browser's local storage.

An accepted result means DSH accepted the message, not that the Agent completed the requested work. A rejected batch remains editable. An uncertain result stays locked until you check the session and explicitly unlock retry. An unchanged retry uses the same request identity after either rejection or an uncertain result; editing turns it into a new batch with a new request identity.

The shared DSH preview owns file watching. ClearPane holds its visible document snapshot during selection, comment editing, batch review, and sending, then applies the latest content when the interaction ends. A same-tab file switch is held while comments are pending; send or clear them first. If a quote becomes stale after an update, use **重新选择引用**; comment text is preserved.

Drafts are isolated by DSH session and document resource. Paths, content signatures, comments, and pending send state are stored in this browser's local storage so they can survive tab closure, page refreshes, restarts, and plugin disable/re-enable. Markdown bodies and images are never stored. Successful sending or clearing removes the corresponding saved data. Disable the bundle to restore DSH's built-in Markdown renderer without deleting saved drafts.

## Verify

```sh
npm run test:dsh
npm test
```
