# FlowFoundry

Your own **Coder** from [FlowFoundry](https://flowfoundry.ai), in a chat panel beside your code.

- **Local.** It works on the folder you have open: explains it, finds things, changes files, runs your tests. You see every change line by line and approve it or not, and every command waits for your yes. What it is doing is said while it works.
- **Remote.** Pick one of your apps, MCPAs or repositories on FlowFoundry and open it here, or ask for something new, as in your FlowFoundry chat.
- **One history.** Each conversation is in your FlowFoundry chat too, marked *FlowFoundry Code*, where you can read it and carry it on.
- **No password in your editor.** You allow the editor once, on your own FlowFoundry page, and can end it there at any time.

## Getting started

1. Open the **FlowFoundry** panel in the secondary side bar, on the right. If it is closed, run **FlowFoundry: Focus on Coder View** from the Command Palette.
2. The address at the top is the platform you sign in at. If yours is another, press it and pick yours, or type its address.
3. Press **Connect**. Your browser opens your FlowFoundry page: check it shows the same code, then press **Allow**.
4. Write to your Coder. The button under the message box says where it works: **Local**, with your folder's name, or **Remote**. Press it to change.

## What your Coder may do in your folder

- It sees only the folder open in the window. Nothing outside it, even through a link.
- It changes nothing and runs nothing until you say yes. An answer you give for *this session* lasts for one conversation, and never covers a risky command, or a file that tells your editor or git what to run.
- A file that holds keys or passwords, such as `.env`, is read only if you allow it, each time.
- In a folder you have not trusted, it reads nothing.
- **Permissions**, at the top, lists what you allowed or denied, here and on your platform. Change how long an answer lasts, or take it back.

## In the conversation

- The tag over each message says which model wrote it, and whether it ran on your own device or in the cloud.
- Rest the mouse on a message to quote it, copy it, ask for another answer, or take your last message back. Taking a message back leaves your files as they are.
- The menu under the message box holds the rest of your FlowFoundry chat's menu, opened there on the same conversation.

## Where your code goes

The files your Coder opens for a question are sent, by way of your FlowFoundry platform, to the AI model of your own tier: a model on your own device, or a cloud one. The panel tells you which before the first time.

## Commands

- **FlowFoundry: Connect to your Coder**
- **FlowFoundry: New conversation**
- **FlowFoundry: Choose where your Coder works (Local or Remote)**
- **FlowFoundry: Choose your platform**
- **FlowFoundry: Open this conversation in FlowFoundry**
- **FlowFoundry: Forget this editor's connection**
