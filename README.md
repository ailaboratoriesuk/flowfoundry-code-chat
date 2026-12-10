# FlowFoundry

Your own **Coder** from [FlowFoundry](https://flowfoundry.ai), in a chat panel beside your code.

![The Coder's panel beside a project it made](docs/panel.png)

- **It works on what you have open.** One of your FlowFoundry projects, or a folder on your computer. It explains the code, finds things, changes files and runs your tests. You see every change line by line and approve it or not, and every command waits for your yes.
- **All it can do on FlowFoundry, it can do here.** Pictures, films and music for your project, the web, a file from your Assets, and publishing your app when you ask.
- **New projects.** Give a name, pick a template, and it opens with an address of its own where you can see it run.
- **Several conversations at once.** All the conversations of the open project are in one list, whether you had them here, in the online editor or in your FlowFoundry chat. One can work while you read another.
- **The rest, without leaving your code.** Your compute devices and what runs on them, what you share, and your support tickets, at the top of the panel.
- **No password in your editor.** You allow the editor once, on your own FlowFoundry page, and can end it there at any time.

## Getting started

1. Open the **FlowFoundry** panel in the secondary side bar, on the right. If it is closed, run **FlowFoundry: Focus on Coder View** from the Command Palette.
2. The address at the top is the FlowFoundry you sign in at. If yours is another, press it and pick yours, or type its address.
3. Press **Connect**. Your browser opens your FlowFoundry page: check it shows the same code, then press **Allow**.
4. Open a folder, or one of your FlowFoundry projects (**FlowFoundry: Open a project** or **FlowFoundry: New project** in the Command Palette). Then write to your Coder: it works on what is open.

A project opens in its own container on your compute device, over SSH, with Microsoft's extension Remote - SSH. Only your computer's public key is sent, never the private one.

## What your Coder may do with your files

- It sees only the folder open in the window. Nothing outside it, even through a link.
- It changes none of your files and runs nothing until you say yes. An answer you give for *this session* lasts for one conversation, and never covers a risky command, or a file that tells your editor or git what to run.
- What it makes for a FlowFoundry project, or brings from your Assets, goes into the project's `resources` folder as a new file. In a folder of your own it asks first.
- A file that holds keys or passwords, such as `.env`, is read only if you allow it, each time.
- In a folder you have not trusted, it reads nothing.
- **Permissions**, at the top, lists what you allowed or denied, here and on FlowFoundry. Change how long an answer lasts, or take it back.

## In the conversation

- **See it**, the eye at the top, opens your project in the browser.
- The tag over each message says which model wrote it, and whether it ran on your own device or in the cloud.
- Rest the mouse on a message to quote it, copy it, ask for another answer, or take your last message back. Taking a message back leaves your files as they are.
- The menu under the message box holds the rest of your FlowFoundry chat's menu, opened there on the same conversation.

## Where your code goes

The files your Coder opens for a question are sent, by way of your FlowFoundry, to the AI model of your own tier: a model on your own device, or a cloud one. The panel tells you which before the first time.

## Commands

- **FlowFoundry: Connect to your Coder**
- **FlowFoundry: New project**
- **FlowFoundry: Open a project**
- **FlowFoundry: New conversation**
- **FlowFoundry: Choose your FlowFoundry address**
- **FlowFoundry: Open this conversation in FlowFoundry**
- **FlowFoundry: Forget this editor's connection**
