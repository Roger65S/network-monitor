# Network Monitor

A live map of where your PC's internet traffic goes, for Windows 11. It's made for people who are new to networking: click anything and it tells you what it is, in plain words.

Free and open source, under the MIT license.

![The live map: programs on this PC on the left, then the router and the provider, then companies on the internet on the right](docs/map.png)

*The pictures use a made-up PC and network.*

## What it does

- **Live map** of which programs are talking, who they're talking to, and how much. More light on a line means more data.
- **Delay and lost packets** for each part of the way: to your router, to your provider and out to the internet. If something is slow, it says where the trouble starts and what to try.
- **Downloads**: where each file came from, what it really is, who signed it, and common tricks such as a program dressed up as a PDF. You can scan a file with Windows' own antivirus.
- **Safety**: looks at your firewall, Wi-Fi lock, open doors, remote access, unlocked traffic and more.
- **Safeguard**: one button that closes the ways into your PC most people don't use. It lists every change first, Windows asks for your permission, and **Undo** puts your old settings back. For things it can't change, like a soundbar or a phone, it gives short steps.
- **Improve**: a speed test, a name lookup test, and what would help most, with steps to do it and to undo it.
- **Nearby**: the Bluetooth devices and Wi-Fi networks your PC can pick up. For a device: what it probably is, who made it and roughly how near it is. For a network: its lock, channel, and how crowded that channel is.
- **Learn**: 12 short lessons with something to try in each, using your own connection as the example.

![The downloads page, warning about a program that pretends to be a PDF](docs/downloads.png)

![Safeguard, listing three changes with a tick box for each and a button to make them](docs/safeguard.png)

![Bluetooth devices around the PC, nearer the middle when their signal is stronger](docs/nearby.png)

![A lesson about lost packets, with a slider to try it out](docs/learn.png)

## Install

You need Windows 11 and [Node.js 24](https://nodejs.org) or newer. There is nothing else to install.

1. Download this project (**Code**, then **Download ZIP**) and unzip it, or clone it.
2. In that folder, run:

   ```powershell
   node launch.mjs
   ```

3. For a desktop icon, run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File shortcut.ps1
   ```

The first start takes a few seconds, because it builds its small Windows programs with the compiler that comes with Windows.

## What it can and can't see

- It sees **who** your programs talk to and **how much**. It can't read **what's inside**, because nearly all traffic is locked. It never tries to unlock it.
- It works without administrator rights and changes nothing by itself. Only Safeguard changes settings, only the ones you tick, and only after you say yes to Windows.
- Safeguard can turn the firewall on, set your network to Public, turn off Remote Desktop and Remote Assistance, turn on Defender's network protection, turn off SMB 1, and limit Nearby sharing to your own devices. It skips what's already safe, what doesn't exist on your version of Windows, and what a workplace manages.
- Company names come from a list of address ranges that's built in. Some addresses don't say who they are.
- Nearby can only guess. Distance comes from signal strength, direction can't be known, and phones hide whose they are on purpose. Windows shares Wi-Fi names only when Location is turned on.
- The checks catch common tricks. They don't replace an antivirus.
- Its own window needs two Microsoft WebView2 files that come with the Visual Studio 2022 Build Tools. Without them, it opens in a Microsoft Edge window, which works the same.

## Privacy

Everything stays on your PC. The page is only reachable from your own computer, and it can't load or send anything elsewhere. If several people are signed in to the same PC at once, they could open the page too.

- **Always**: it sends small pings to your router, your provider and a public address to measure delay.
- **Only when you click**: the speed test and name lookup test, following a packet, asking an unknown address who it is, and looking for devices at home.
- **Only while the Nearby page is open**: listening for Bluetooth devices and Wi-Fi networks. It never connects to them, and what it hears is never saved. Names you give to devices yourself are kept on your PC.
- **Behind the page**: a blurred copy of your own desktop picture, drawn on your PC.
- **Saved for 30 days**: delay, lost packets and total amounts. Never which sites or programs. You can turn this off or delete it on the History page.

Your history, and the old settings Safeguard keeps for Undo, are in the `.network-monitor` folder in your user folder.

## For developers

| File | What it does |
| --- | --- |
| `eyes.cs` | Reads the network from Windows and prints one JSON line at a time |
| `air.cs`, `air.mjs` | Listen for nearby devices and networks, and work out what they are |
| `server.mjs` | Keeps the current picture and answers the page, on `127.0.0.1:5240` |
| `guard.mjs`, `safe.js` | Safeguard: what it can change, how it asks, and Undo |
| `health.js` | Decides if the connection is healthy and where trouble starts |
| `downloads.mjs`, `checks.mjs` | Look at files and settings |
| `map.js`, `pages.js`, `nearby.js`, `learn.js`, `backdrop.js` | The map, the pages, the lessons and the picture behind them |
| `test/pretend.mjs` | A made-up PC and network, for tests and pictures |

Run the tests with `npm test`. They take about 10 seconds.

## License

[MIT](LICENSE). Network Monitor is an independent project. It is not connected to any company named here.
