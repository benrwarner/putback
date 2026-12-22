---
title: Things to say
description: Example requests, and how putback behaves when your agent uses it.
---
Talk the way you normally would. Your agent picks the right tool.

| You say | What happens |
|---|---|
| "Where are my M3 screws?" | Tells you the shelf, bucket and how many are free |
| "I'm grabbing two ESP32s for the weather station." | Takes 2 out, listed under that project |
| "I put the servo back." | Returns it and says which drawer it belongs in |
| "One of the relays burnt out." | Marks 1 as used up |
| "The 50 resistors I ordered arrived." | Adds 50 to the stock |
| "There are only 12 left in the LED drawer." | Corrects the count |
| "The servos are in bucket 9 now." | Moves the drawer |
| "Add C25804, 100 of them, shelf 2 bucket 14." | Looks it up and adds it |
| "What is in the robot arm?" | Lists the project's parts |
| "What should I order?" | Lists what is low or out |
| "What did I take yesterday?" | Reads the history |

## Planning a build

> "Help me plan a plant waterer, and hold the parts we pick."

The agent makes a planned project and reserves parts as you settle on them. Nothing leaves a drawer, and it tells you what you are short of. When you say "I'm starting on the plant waterer", it takes everything out and lists where each part is.

## Putting away a delivery

> "Here is a photo of my packing slip, put these away."

In an app that can read photos, the agent first shows what it would add and change. Nothing happens until you agree.

## What it will not do

- **Guess.** If a name fits several parts, nothing changes and the agent asks which one you mean.
- **Take what is not there.** If there are not enough, it says so instead of taking fewer.
- **Delete.** Parts and projects can only be deleted in the web page.

Every change shows on the wall and in the history with the agent's name, so you can always check what it did.
