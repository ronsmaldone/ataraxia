// Ataraxia's Mac window. The planner itself is served by server.py; this shows it and starts it if needed.
import AppKit
import WebKit

let home = URL(string: "http://localhost:4848/")!

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var loaded = false
    let loginItem = NSMenuItem(title: "Start at Login", action: #selector(toggleLogin), keyEquivalent: "")
    let plist = NSHomeDirectory() + "/Library/LaunchAgents/local.planner.plist"
    let loginCopy = NSHomeDirectory() + "/Library/Application Support/PlannerApp/app"
    var startsAtLogin: Bool { FileManager.default.fileExists(atPath: plist) }

    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.mainMenu = menu()
        web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        web.navigationDelegate = self
        web.uiDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Ataraxia"
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 420, height: 480)
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("PlannerWindow")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        loginItem.state = startsAtLogin ? .on : .off
        guard hasPython() else { return askForPython() }
        // After an update, refresh the copy that runs at login.
        if startsAtLogin && !loginCopyIsCurrent() { setLogin(true) { _ in self.connect() } } else { connect() }
    }

    // Closing the window keeps the app in the Dock; clicking the icon brings the window back.
    func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil)
        return true
    }

    // MARK: finding or starting the planner

    func isUp(_ done: @escaping (Bool) -> Void) {
        var r = URLRequest(url: home.appendingPathComponent("api/ping"))
        r.timeoutInterval = 2
        r.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: r) { data, _, _ in
            let ok = data.flatMap { String(data: $0, encoding: .utf8) }?.contains("\"brief\"") ?? false
            DispatchQueue.main.async { done(ok) }
        }.resume()
    }

    func connect(_ attempt: Int = 0) {
        isUp { up in
            if up { self.web.load(URLRequest(url: home)); return }
            // Give the login copy a few seconds after a restart before starting our own.
            if attempt == (self.startsAtLogin ? 8 : 0) { self.startServer() }
            if attempt > 40 { self.failed(); return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.connect(attempt + 1) }
        }
    }

    func startServer() {
        guard let script = Bundle.main.path(forResource: "server", ofType: "py", inDirectory: "planner") else { return }
        let log = NSHomeDirectory() + "/Library/Logs/Ataraxia.log"
        if !FileManager.default.fileExists(atPath: log) { FileManager.default.createFile(atPath: log, contents: nil) }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        p.arguments = ["-B", "-u", script] // -B: writing caches into the app would break its signature
        if let h = FileHandle(forWritingAtPath: log) { h.seekToEndOfFile(); p.standardOutput = h; p.standardError = h }
        try? p.run() // keeps running after Ataraxia quits, so reminders still arrive
    }

    func failed() {
        let a = NSAlert()
        a.messageText = "Ataraxia couldn't start"
        a.informativeText = "Details are in Library/Logs/Ataraxia.log in your home folder. Your data hasn't been changed."
        a.addButton(withTitle: "Try Again")
        a.addButton(withTitle: "Quit")
        if a.runModal() == .alertFirstButtonReturn { connect() } else { NSApp.terminate(nil) }
    }

    // MARK: what Ataraxia needs

    func hasPython() -> Bool {
        // /usr/bin/python3 is only a placeholder until Apple's command line tools are installed.
        run("/usr/bin/xcode-select", ["-p"]) == 0 && FileManager.default.isExecutableFile(atPath: "/usr/bin/python3")
    }
    func run(_ path: String, _ args: [String]) -> Int32 {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: path); p.arguments = args
        p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return -1 }
        p.waitUntilExit()
        return p.terminationStatus
    }
    func askForPython() {
        let a = NSAlert()
        a.messageText = "Ataraxia needs Apple's command line tools"
        a.informativeText = "They're free from Apple and include Python, which Ataraxia runs on. Click Install, follow Apple's steps, then come back and click Continue."
        a.addButton(withTitle: "Install")
        a.addButton(withTitle: "Continue")
        a.addButton(withTitle: "Quit")
        switch a.runModal() {
        case .alertFirstButtonReturn: _ = run("/usr/bin/xcode-select", ["--install"]); DispatchQueue.main.async { self.askForPython() }
        case .alertSecondButtonReturn: if hasPython() { connect() } else { DispatchQueue.main.async { self.askForPython() } }
        default: NSApp.terminate(nil)
        }
    }

    // MARK: starting at login

    func loginCopyIsCurrent() -> Bool {
        guard let mine = Bundle.main.resourcePath.map({ $0 + "/planner" }) else { return true }
        return ["server.py", "static/index.html", "static/app.css", "static/logic.js", "static/app.js"].allSatisfy {
            FileManager.default.contentsEqual(atPath: mine + "/" + $0, andPath: loginCopy + "/" + $0)
        }
    }
    func setLogin(_ on: Bool, done: @escaping (Bool) -> Void) {
        guard let script = Bundle.main.path(forResource: "Start at login", ofType: "command", inDirectory: "planner") else { return done(false) }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/bash")
        p.arguments = [script] + (on ? [] : ["--remove"])
        p.environment = ProcessInfo.processInfo.environment.merging(["PLANNER_NO_OPEN": "1"]) { $1 }
        p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
        p.terminationHandler = { p in DispatchQueue.main.async {
            let ok = p.terminationStatus == 0 && self.startsAtLogin == on
            self.loginItem.state = self.startsAtLogin ? .on : .off
            done(ok)
        } }
        do { try p.run() } catch { done(false) }
    }
    @objc func toggleLogin() {
        let on = !startsAtLogin
        setLogin(on) { ok in
            if !ok { self.loginProblem() }
            if !on { self.connect() } // removing it stops the shared copy, so start one for this window
        }
    }
    func loginProblem() {
        let a = NSAlert(); a.messageText = "That setting couldn't be changed"
        a.informativeText = "Check that Ataraxia is allowed in System Settings, under General, Login Items & Extensions."
        a.runModal()
    }
    func offerLogin() {
        guard !startsAtLogin, !UserDefaults.standard.bool(forKey: "askedAboutLogin") else { return }
        UserDefaults.standard.set(true, forKey: "askedAboutLogin")
        let a = NSAlert()
        a.messageText = "Start Ataraxia's reminders when you log in?"
        a.informativeText = "This lets reminders and the Monday 8 am summary arrive even when Ataraxia is closed. You can change it later in the Ataraxia menu."
        a.addButton(withTitle: "Start at Login")
        a.addButton(withTitle: "Not Now")
        a.beginSheetModal(for: window) { if $0 == .alertFirstButtonReturn { self.setLogin(true) { ok in if !ok { self.loginProblem() } } } }
    }

    @objc func reload() { if loaded { web.reload() } else { connect() } }
    @objc func showWindow() { window.makeKeyAndOrderFront(nil) }

    // MARK: web view

    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { loaded = true; offerLogin() }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { loaded = false; connect() }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if a.shouldPerformDownload { return decisionHandler(.download) }
        guard let url = a.request.url else { return decisionHandler(.cancel) }
        if url.host == home.host && url.port == home.port { return decisionHandler(.allow) }
        if url.scheme == "https" || url.scheme == "http" { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }
    func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping (URL?) -> Void) {
        let p = NSSavePanel()
        p.nameFieldStringValue = name
        p.beginSheetModal(for: window) { answer in
            guard answer == .OK, let url = p.url else { return completionHandler(nil) }
            try? FileManager.default.removeItem(at: url) // the save panel already asked about replacing
            completionHandler(url)
        }
    }

    // MARK: menus

    func menu() -> NSMenu {
        let bar = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let m = NSMenu(title: title); items.forEach(m.addItem)
            let top = NSMenuItem(); top.submenu = m; bar.addItem(top)
            return m
        }
        func item(_ t: String, _ s: Selector, _ k: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: s, keyEquivalent: k); i.keyEquivalentModifierMask = mods; return i
        }
        _ = add("Ataraxia", [item("About Ataraxia", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(), loginItem, .separator(),
                            item("Hide Ataraxia", #selector(NSApplication.hide(_:)), "h"),
                            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]), .separator(),
                            item("Quit Ataraxia", #selector(NSApplication.terminate(_:)), "q")])
        _ = add("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
                         item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
                         item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a")])
        _ = add("View", [item("Reload", #selector(reload), "r"),
                         item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])])
        NSApp.windowsMenu = add("Window", [item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
                                           item("Close", #selector(NSWindow.performClose(_:)), "w"),
                                           item("Show Ataraxia", #selector(showWindow), "0")])
        return bar
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
