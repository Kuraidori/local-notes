import AppKit
import Foundation
import WebKit

final class LocalNotesAppDelegate: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var serverProcess: Process?
    private var serverURL: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()
        setupWindowAndWebView()
        startBundledServer()
    }

    func applicationWillTerminate(_ notification: Notification) {
        stopServer()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
        }
        return true
    }

    // MARK: - Window & WKWebView
    private func setupWindowAndWebView() {
        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")

        let userContent = WKUserContentController()
        let markNativeScript = WKUserScript(
            source: "document.documentElement.classList.add('is-macos-app');",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        userContent.addUserScript(markNativeScript)
        userContent.add(self, name: "nativeApp")
        config.userContentController = userContent

        let rect = NSRect(x: 0, y: 0, width: 1320, height: 840)
        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "Local Notes"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovableByWindowBackground = false
        window.minSize = NSSize(width: 780, height: 520)
        window.center()
        window.setFrameAutosaveName("LocalNotesMainWindow")

        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.uiDelegate = self
        webView.navigationDelegate = self

        // Subtle matching background while loading
        let loadingHTML = """
        <!doctype html><html><head><style>
        html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;
        background:#f7f6f3;color:#6e6c67;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:14px;}
        @media(prefers-color-scheme:dark){html,body{background:#191919;color:#9c9a95;}}
        </style></head><body>Starting Local Notes…</body></html>
        """
        webView.loadHTMLString(loadingHTML, baseURL: nil)

        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    // MARK: - Bundled Local Python Server Lifecycle
    private func startBundledServer() {
        guard let resourceURL = Bundle.main.resourceURL else {
            showFatalError("App resources directory could not be located.")
            return
        }
        let appDir = resourceURL.appendingPathComponent("app", isDirectory: true)
        let serverScript = appDir.appendingPathComponent("server.py")
        guard FileManager.default.fileExists(atPath: serverScript.path) else {
            showFatalError("Bundled server.py was not found inside Local Notes.app.")
            return
        }

        // Store user config cleanly in ~/Library/Application Support/Local Notes/config.json
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let cfgDir = appSupport.appendingPathComponent("Local Notes", isDirectory: true)
        try? FileManager.default.createDirectory(at: cfgDir, withIntermediateDirectories: true)
        let cfgPath = cfgDir.appendingPathComponent("config.json").path

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        proc.arguments = [serverScript.path, "--host", "127.0.0.1", "--port", "0"]
        proc.currentDirectoryURL = appDir

        var env = ProcessInfo.processInfo.environment
        env["LOCAL_NOTES_CONFIG"] = cfgPath
        env["PYTHONUNBUFFERED"] = "1"
        proc.environment = env

        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe

        var loaded = false
        outPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let chunk = String(data: data, encoding: .utf8) else { return }
            for line in chunk.components(separatedBy: .newlines) {
                if line.hasPrefix("READY "), !loaded {
                    let urlStr = String(line.dropFirst(6)).trimmingCharacters(in: .whitespacesAndNewlines)
                    if let url = URL(string: urlStr) {
                        loaded = true
                        DispatchQueue.main.async {
                            self?.serverURL = url
                            self?.webView.load(URLRequest(url: url))
                        }
                    }
                }
            }
        }

        do {
            try proc.run()
            self.serverProcess = proc
        } catch {
            showFatalError("Could not start Local Notes server: \(error.localizedDescription)")
        }
    }

    private func stopServer() {
        guard let proc = serverProcess else { return }
        if proc.isRunning {
            proc.terminate()
            proc.waitUntilExit()
        }
        serverProcess = nil
    }

    private func showFatalError(_ message: String) {
        DispatchQueue.main.async {
            let alert = NSAlert()
            alert.alertStyle = .critical
            alert.messageText = "Local Notes Could Not Start"
            alert.informativeText = message
            alert.addButton(withTitle: "Quit")
            alert.runModal()
            NSApp.terminate(nil)
        }
    }

    // MARK: - Native JS Bridge (NSOpenPanel Folder Chooser)
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let dict = message.body as? [String: Any],
              let action = dict["action"] as? String else { return }

        if action == "pickFolder" {
            DispatchQueue.main.async {
                let panel = NSOpenPanel()
                panel.title = "Choose Vault Folder"
                panel.prompt = "Open Vault"
                panel.canChooseFiles = false
                panel.canChooseDirectories = true
                panel.canCreateDirectories = true
                panel.allowsMultipleSelection = false

                panel.beginSheetModal(for: self.window) { response in
                    let selectedPath = (response == .OK) ? (panel.url?.path ?? "") : ""
                    let escaped = selectedPath
                        .replacingOccurrences(of: "\\", with: "\\\\")
                        .replacingOccurrences(of: "'", with: "\\'")
                    self.webView.evaluateJavaScript("window.__onNativeFolderPicked && window.__onNativeFolderPicked('\(escaped)');", completionHandler: nil)
                }
            }
        }
    }

    // MARK: - WKUIDelegate (Native Alerts, Confirms, Prompts & External Links)
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "Local Notes"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "Confirm")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn)
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = prompt
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")

        let input = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        input.stringValue = defaultText ?? ""
        alert.accessoryView = input
        alert.window.initialFirstResponder = input

        alert.beginSheetModal(for: window) { response in
            if response == .alertFirstButtonReturn {
                completionHandler(input.stringValue)
            } else {
                completionHandler(nil)
            }
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    // MARK: - Native macOS Menu Bar
    private func setupMainMenu() {
        let mainMenu = NSMenu()

        // 1. App Menu
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About Local Notes", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Local Notes", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Local Notes", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)

        // 2. File Menu
        let fileItem = NSMenuItem()
        let fileMenu = NSMenu(title: "File")
        fileMenu.addItem(withTitle: "New Page", action: #selector(menuNewPage), keyEquivalent: "n")
        fileMenu.addItem(withTitle: "Open Vault Folder…", action: #selector(menuOpenVault), keyEquivalent: "o")
        fileMenu.addItem(withTitle: "Quick Search…", action: #selector(menuQuickSearch), keyEquivalent: "k")
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        fileItem.submenu = fileMenu
        mainMenu.addItem(fileItem)

        // 3. Edit Menu (required for ⌘C / ⌘V / ⌘X / ⌘Z / ⌘A inside WKWebView!)
        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        mainMenu.addItem(editItem)

        // 4. View Menu
        let viewItem = NSMenuItem()
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(withTitle: "Reload", action: #selector(menuReload), keyEquivalent: "r")
        viewMenu.addItem(withTitle: "Toggle Dark Mode", action: #selector(menuToggleTheme), keyEquivalent: "")
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "Zoom In", action: #selector(menuZoomIn), keyEquivalent: "+")
        viewMenu.addItem(withTitle: "Zoom Out", action: #selector(menuZoomOut), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "Actual Size", action: #selector(menuZoomReset), keyEquivalent: "0")
        viewMenu.addItem(.separator())
        let fullScreen = viewMenu.addItem(withTitle: "Toggle Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.command, .control]
        viewItem.submenu = viewMenu
        mainMenu.addItem(viewItem)

        // 5. Window Menu
        let winItem = NSMenuItem()
        let winMenu = NSMenu(title: "Window")
        winMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        winMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        winItem.submenu = winMenu
        mainMenu.addItem(winItem)

        NSApp.mainMenu = mainMenu
        NSApp.windowsMenu = winMenu
    }

    @objc private func menuNewPage() {
        webView.evaluateJavaScript("window.__localNotes?.createNewNote('');", completionHandler: nil)
    }

    @objc private func menuOpenVault() {
        webView.evaluateJavaScript("window.__localNotes?.vaultPicker?.open(window.__localNotes?.config?.activeVault || '');", completionHandler: nil)
    }

    @objc private func menuQuickSearch() {
        webView.evaluateJavaScript("window.__localNotes?.commandPalette?.open();", completionHandler: nil)
    }

    @objc private func menuReload() {
        webView.reload()
    }

    @objc private func menuToggleTheme() {
        webView.evaluateJavaScript("window.__localNotes?._toggleTheme();", completionHandler: nil)
    }

    @objc private func menuZoomIn() {
        webView.pageZoom = min(2.0, webView.pageZoom + 0.1)
    }

    @objc private func menuZoomOut() {
        webView.pageZoom = max(0.7, webView.pageZoom - 0.1)
    }

    @objc private func menuZoomReset() {
        webView.pageZoom = 1.0
    }
}

let app = NSApplication.shared
let delegate = LocalNotesAppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
