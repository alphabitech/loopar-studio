/**
 * Loopar Studio as an app of the Mac: a window of its own, with its icon and
 * its menu. What it shows is the page of Studio, that the `loopar` program
 * serves (src/window): here there is nothing of what it does. bin/app.ts
 * makes the app with this, the icon and an Info.plist.
 *
 * It asks `loopar studio --url` where the page is, which starts its server
 * when it isn't there, and shows it with the web view of the system.
 */
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface Studio : NSObject <NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate>
@property(strong) NSWindow *window;
@property(strong) WKWebView *web;
/** The folder it was opened with: a Loopar. */
@property(copy) NSString *folder;
@property BOOL connecting;
@property BOOL leaving;
@property(strong) NSMapTable<WKDownload *, NSURL *> *downloads;
@end

@implementation Studio

// ─── where the page is ──────────────────────────────────────────────────────

/** What a command says, or nil when it takes too long. */
static NSString *run(NSString *program, NSArray<NSString *> *arguments, NSTimeInterval atMost) {
  NSTask *task = [NSTask new];
  NSPipe *said = [NSPipe pipe];
  task.executableURL = [NSURL fileURLWithPath:program];
  task.arguments = arguments;
  task.currentDirectoryURL = [NSURL fileURLWithPath:NSHomeDirectory()];
  task.standardInput = [NSFileHandle fileHandleWithNullDevice];
  task.standardOutput = said;
  task.standardError = said;
  // Not until the end of what is said: what your shell leaves running in the background keeps it open.
  NSMutableData *all = [NSMutableData new];
  dispatch_semaphore_t over = dispatch_semaphore_create(0);
  said.fileHandleForReading.readabilityHandler = ^(NSFileHandle *from) {
    NSData *more = from.availableData;
    @synchronized(all) { [all appendData:more]; }
    if (!more.length) from.readabilityHandler = nil;
  };
  task.terminationHandler = ^(NSTask *ended) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 4), dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{ dispatch_semaphore_signal(over); });
  };
  if (![task launchAndReturnError:nil]) return nil;
  BOOL late = dispatch_semaphore_wait(over, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(atMost * NSEC_PER_SEC))) != 0;
  said.fileHandleForReading.readabilityHandler = nil;
  if (late) { [task terminate]; return nil; }
  @synchronized(all) { return [[NSString alloc] initWithData:all encoding:NSUTF8StringEncoding]; }
}

/** The address of the page, for one use; `trouble` says why there is none. */
- (NSURL *)addressFor:(NSString *)folder trouble:(NSString **)trouble {
  NSString *program = [NSBundle.mainBundle objectForInfoDictionaryKey:@"LooparProgram"];
  if (![NSFileManager.defaultManager isExecutableFileAtPath:program]) {
    *trouble = [NSString stringWithFormat:@"The program isn't at %@. Make it again: bun run build, in the folder of Loopar Studio.", program];
    return nil;
  }
  NSArray *arguments = folder.length ? @[ program, @"studio", @"--url", folder ] : @[ program, @"studio", @"--url" ];
  // Through your shell: opened from the Dock, an app doesn't have the PATH of your terminal, and git and its helpers are found there.
  NSString *shell = NSProcessInfo.processInfo.environment[@"SHELL"];
  if (![@[ @"zsh", @"bash" ] containsObject:shell.lastPathComponent ?: @""]) shell = @"/bin/zsh";
  NSString *said = run(shell, [@[ @"-l", @"-i", @"-c", @"exec \"$0\" \"$@\"" ] arrayByAddingObjectsFromArray:arguments], 40);
  NSURL *url = [self addressIn:said];
  // Whatever your shell does when it starts, it isn't needed for this.
  if (!url) { said = run(program, [arguments subarrayWithRange:NSMakeRange(1, arguments.count - 1)], 40) ?: said; url = [self addressIn:said]; }
  if (!url) *trouble = said.length ? said : @"It didn't answer.";
  return url;
}

- (NSURL *)addressIn:(NSString *)said {
  for (NSString *line in [said componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet].reverseObjectEnumerator) {
    NSRange at = [line rangeOfString:@"http://127.0.0.1:"];
    if (at.location != NSNotFound) return [NSURL URLWithString:[[line substringFromIndex:at.location] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet]];
  }
  return nil;
}

- (void)connect {
  if (self.connecting) return;
  self.connecting = YES;
  NSString *folder = self.folder;
  self.folder = nil;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSString *trouble = nil;
    NSURL *url = [self addressFor:folder trouble:&trouble];
    dispatch_async(dispatch_get_main_queue(), ^{
      self.connecting = NO;
      if (url) [self.web loadRequest:[NSURLRequest requestWithURL:url]];
      else [self tell:@"Loopar Studio doesn't start" because:trouble];
    });
  });
}

/** A page of the app itself, when there is no other. */
- (void)tell:(NSString *)title because:(NSString *)why {
  NSString *(^safe)(NSString *) = ^(NSString *text) {
    text = [text stringByReplacingOccurrencesOfString:@"&" withString:@"&amp;"];
    return [text stringByReplacingOccurrencesOfString:@"<" withString:@"&lt;"];
  };
  NSString *page = [NSString stringWithFormat:@"<!doctype html><meta charset=utf-8><meta name=color-scheme content='light dark'><style>body{font:14px/1.5 -apple-system;margin:0;height:100vh;display:grid;place-content:center;gap:10px;justify-items:start;padding:0 12vw;background:light-dark(#fff,#17161f);color:light-dark(#1c1a26,#e9e6f2)}h1{font-size:19px;margin:0}pre{font:12px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;margin:0;opacity:.75;max-height:50vh;overflow:auto}button{font:inherit;font-weight:600;padding:6px 14px;border:0;border-radius:5px;color:#fff;background:#a41be6;margin-top:8px}</style><h1>%@</h1><pre>%@</pre><button onclick=\"webkit.messageHandlers.studio.postMessage('connect')\">Try again</button>", safe(title), safe(why)];
  [self.web loadHTMLString:page baseURL:nil];
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
  // Only from the page itself, not from the site that is seen inside it.
  if (message.frameInfo.isMainFrame && [message.body isEqual:@"connect"]) [self connect];
}

// ─── the window ─────────────────────────────────────────────────────────────

static NSColor *hex(uint32_t c) { return [NSColor colorWithSRGBRed:((c >> 16) & 255) / 255.0 green:((c >> 8) & 255) / 255.0 blue:(c & 255) / 255.0 alpha:1]; }

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
  [self makeMenu];
  self.downloads = [NSMapTable strongToStrongObjectsMapTable];

  WKWebViewConfiguration *config = [WKWebViewConfiguration new];
  [config.userContentController addScriptMessageHandler:self name:@"studio"];
  if (@available(macOS 12.3, *)) config.preferences.elementFullscreenEnabled = YES;
  self.web = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 1500, 950) configuration:config];
  self.web.navigationDelegate = self;
  self.web.UIDelegate = self;
  self.web.pageZoom = [NSUserDefaults.standardUserDefaults doubleForKey:@"zoom"] ?: 1;
  if (@available(macOS 13.3, *)) self.web.inspectable = YES;

  // As the bars of the page, so that the title isn't a strip of another color.
  NSColor *base = [NSColor colorWithName:nil dynamicProvider:^NSColor *(NSAppearance *look) {
    NSAppearanceName name = [look bestMatchFromAppearancesWithNames:@[ NSAppearanceNameAqua, NSAppearanceNameDarkAqua ]];
    return hex([name isEqualToString:NSAppearanceNameDarkAqua] ? 0x201e2b : 0xf1eff7);
  }];
  // Nothing white while it comes.
  [self.web setValue:@NO forKey:@"drawsBackground"];
  self.web.underPageBackgroundColor = base;

  self.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1500, 950)
                                            styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
                                              backing:NSBackingStoreBuffered
                                                defer:NO];
  self.window.releasedWhenClosed = NO;
  self.window.title = @"Loopar Studio";
  self.window.titleVisibility = NSWindowTitleHidden;
  self.window.titlebarAppearsTransparent = YES;
  self.window.backgroundColor = base;
  self.window.minSize = NSMakeSize(720, 480);
  self.window.tabbingMode = NSWindowTabbingModeDisallowed;
  self.window.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
  self.window.contentView = self.web;
  self.window.delegate = self;
  [self.window center];
  // Where it was left.
  [self.window setFrameAutosaveName:@"main"];
  [self.window makeKeyAndOrderFront:nil];
  [NSApp activateIgnoringOtherApps:YES];
  [self connect];
}

- (BOOL)applicationSupportsSecureRestorableState:(NSApplication *)app { return YES; }
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return YES; }
- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
  [self.window makeKeyAndOrderFront:nil];
  return YES;
}

/** `open -a "Loopar Studio" <folder>`, or a folder dropped on its icon. */
- (void)application:(NSApplication *)app openFiles:(NSArray<NSString *> *)files {
  NSString *folder = files.firstObject;
  if (self.web) {
    [self.window makeKeyAndOrderFront:nil];
    [self ifNothingIsLost:^(BOOL go) { if (go) { self.folder = folder; [self connect]; } }];
  } else self.folder = folder;
  [app replyToOpenOrPrint:NSApplicationDelegateReplySuccess];
}

// ─── what isn't saved ───────────────────────────────────────────────────────

/** Asks before leaving files with changes. A page that doesn't answer doesn't hold you. */
- (void)ifNothingIsLost:(void (^)(BOOL go))then {
  __block BOOL answered = NO;
  void (^once)(NSInteger) = ^(NSInteger files) {
    if (answered) return;
    answered = YES;
    if (files < 1) { then(YES); return; }
    NSAlert *alert = [NSAlert new];
    alert.messageText = files > 1 ? [NSString stringWithFormat:@"%ld files have changes that aren't saved", (long)files] : @"A file has changes that aren't saved";
    alert.informativeText = @"They are lost if you go on.";
    [alert addButtonWithTitle:@"Go back"];
    [alert addButtonWithTitle:@"Leave without saving"].hasDestructiveAction = YES;
    [self.window makeKeyAndOrderFront:nil];
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse answer) { then(answer == NSAlertSecondButtonReturn); }];
  };
  [self.web evaluateJavaScript:@"window.studioUnsaved ? window.studioUnsaved() : 0" completionHandler:^(id files, NSError *error) {
    once([files isKindOfClass:NSNumber.class] ? [files integerValue] : 0);
  }];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ once(0); });
}

- (BOOL)windowShouldClose:(NSWindow *)window {
  [NSApp terminate:nil];
  return NO;
}

- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
  if (self.leaving || !self.web) return NSTerminateNow;
  [self ifNothingIsLost:^(BOOL go) {
    self.leaving = go;
    [app replyToApplicationShouldTerminate:go];
  }];
  return NSTerminateLater;
}

// ─── the menu ───────────────────────────────────────────────────────────────

- (void)makeMenu {
  NSMenu *bar = [NSMenu new];
  NSMenu * (^under)(NSString *) = ^(NSString *title) {
    NSMenuItem *item = [bar addItemWithTitle:title action:nil keyEquivalent:@""];
    item.submenu = [[NSMenu alloc] initWithTitle:title];
    return item.submenu;
  };
  void (^with)(NSMenuItem *, NSEventModifierFlags) = ^(NSMenuItem *item, NSEventModifierFlags keys) { item.keyEquivalentModifierMask = keys; };

  NSMenu *app = under(@"Loopar Studio");
  [app addItemWithTitle:@"About Loopar Studio" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
  [app addItem:NSMenuItem.separatorItem];
  [app addItemWithTitle:@"Hide Loopar Studio" action:@selector(hide:) keyEquivalent:@"h"];
  with([app addItemWithTitle:@"Hide Others" action:@selector(hideOtherApplications:) keyEquivalent:@"h"], NSEventModifierFlagCommand | NSEventModifierFlagOption);
  [app addItemWithTitle:@"Show All" action:@selector(unhideAllApplications:) keyEquivalent:@""];
  [app addItem:NSMenuItem.separatorItem];
  [app addItemWithTitle:@"Quit Loopar Studio" action:@selector(terminate:) keyEquivalent:@"q"];

  NSMenu *file = under(@"File");
  [file addItemWithTitle:@"Open a Loopar…" action:@selector(openFolder:) keyEquivalent:@"o"].target = self;
  [file addItem:NSMenuItem.separatorItem];
  [file addItemWithTitle:@"Close File" action:@selector(closeFile:) keyEquivalent:@"w"].target = self;
  with([file addItemWithTitle:@"Close Window" action:@selector(performClose:) keyEquivalent:@"w"], NSEventModifierFlagCommand | NSEventModifierFlagShift);

  // Without these, a web view doesn't copy nor paste.
  NSMenu *edit = under(@"Edit");
  [edit addItemWithTitle:@"Undo" action:@selector(undo:) keyEquivalent:@"z"];
  with([edit addItemWithTitle:@"Redo" action:@selector(redo:) keyEquivalent:@"z"], NSEventModifierFlagCommand | NSEventModifierFlagShift);
  [edit addItem:NSMenuItem.separatorItem];
  [edit addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
  [edit addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
  [edit addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
  [edit addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];

  NSMenu *view = under(@"View");
  [view addItemWithTitle:@"Reload" action:@selector(reload:) keyEquivalent:@"r"].target = self;
  [view addItem:NSMenuItem.separatorItem];
  [view addItemWithTitle:@"Actual Size" action:@selector(zoomReset:) keyEquivalent:@"0"].target = self;
  [view addItemWithTitle:@"Zoom In" action:@selector(zoomIn:) keyEquivalent:@"+"].target = self;
  [view addItemWithTitle:@"Zoom Out" action:@selector(zoomOut:) keyEquivalent:@"-"].target = self;
  [view addItem:NSMenuItem.separatorItem];
  with([view addItemWithTitle:@"Enter Full Screen" action:@selector(toggleFullScreen:) keyEquivalent:@"f"], NSEventModifierFlagCommand | NSEventModifierFlagControl);

  NSMenu *window = under(@"Window");
  [window addItemWithTitle:@"Minimize" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
  [window addItemWithTitle:@"Zoom" action:@selector(performZoom:) keyEquivalent:@""];
  NSApp.mainMenu = bar;
  NSApp.windowsMenu = window;
}

- (void)openFolder:(id)sender {
  NSOpenPanel *panel = [NSOpenPanel openPanel];
  panel.canChooseFiles = NO;
  panel.canChooseDirectories = YES;
  panel.message = @"The folder of a Loopar";
  [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse answer) {
    if (answer == NSModalResponseOK && panel.URL.path) [self application:NSApp openFiles:@[ panel.URL.path ]];
  }];
}

/** The file that is in front; without one, the window. */
- (void)closeFile:(id)sender {
  [self.web evaluateJavaScript:@"!!(window.studioCloseFile && window.studioCloseFile())" completionHandler:^(id did, NSError *error) {
    if (![did isKindOfClass:NSNumber.class] || ![did boolValue]) [self.window performClose:nil];
  }];
}

- (void)reload:(id)sender {
  [self ifNothingIsLost:^(BOOL go) { if (go) [self connect]; }];
}

- (void)zoom:(double)to {
  self.web.pageZoom = MIN(2.5, MAX(0.5, to));
  [NSUserDefaults.standardUserDefaults setDouble:self.web.pageZoom forKey:@"zoom"];
}
- (void)zoomIn:(id)sender { [self zoom:self.web.pageZoom + 0.1]; }
- (void)zoomOut:(id)sender { [self zoom:self.web.pageZoom - 0.1]; }
- (void)zoomReset:(id)sender { [self zoom:1]; }

// ─── where it goes ──────────────────────────────────────────────────────────

/** Its own page is the only one here; an address of the internet is for the browser. */
- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
  NSURL *url = action.request.URL;
  if (action.shouldPerformDownload) { decide(WKNavigationActionPolicyDownload); return; }
  BOOL main = action.targetFrame.isMainFrame, ours = [url.host isEqualToString:@"127.0.0.1"] || [@[ @"about", @"data", @"blob" ] containsObject:url.scheme.lowercaseString ?: @""];
  if (main && !ours) { [self openOutside:url]; decide(WKNavigationActionPolicyCancel); return; }
  decide(WKNavigationActionPolicyAllow);
}

- (void)openOutside:(NSURL *)url {
  if ([@[ @"http", @"https", @"mailto", @"tel" ] containsObject:url.scheme.lowercaseString ?: @""]) [NSWorkspace.sharedWorkspace openURL:url];
}

- (WKWebView *)webView:(WKWebView *)web createWebViewWithConfiguration:(WKWebViewConfiguration *)config forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features {
  [self openOutside:action.request.URL];
  return nil;
}

- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
  // Another one took its place, or it became a download.
  if (error.code == NSURLErrorCancelled || [error.domain isEqualToString:@"WebKitErrorDomain"]) return;
  [self tell:@"The window can't be shown" because:error.localizedDescription];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web { [self connect]; }

// ─── what a page asks for ───────────────────────────────────────────────────

- (NSAlert *)alertOf:(NSString *)text {
  NSAlert *alert = [NSAlert new];
  alert.messageText = @"Loopar Studio";
  alert.informativeText = text ?: @"";
  [alert addButtonWithTitle:@"OK"];
  return alert;
}

- (void)webView:(WKWebView *)web runJavaScriptAlertPanelWithMessage:(NSString *)message initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(void))done {
  [[self alertOf:message] beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse answer) { done(); }];
}

- (void)webView:(WKWebView *)web runJavaScriptConfirmPanelWithMessage:(NSString *)message initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))done {
  NSAlert *alert = [self alertOf:message];
  [alert addButtonWithTitle:@"Cancel"];
  [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse answer) { done(answer == NSAlertFirstButtonReturn); }];
}

- (void)webView:(WKWebView *)web runJavaScriptTextInputPanelWithPrompt:(NSString *)prompt defaultText:(NSString *)text initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSString *))done {
  NSAlert *alert = [self alertOf:prompt];
  [alert addButtonWithTitle:@"Cancel"];
  NSTextField *field = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 280, 24)];
  field.stringValue = text ?: @"";
  alert.accessoryView = field;
  [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse answer) { done(answer == NSAlertFirstButtonReturn ? field.stringValue : nil); }];
}

- (void)webView:(WKWebView *)web runOpenPanelWithParameters:(WKOpenPanelParameters *)asked initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))done {
  NSOpenPanel *panel = [NSOpenPanel openPanel];
  panel.allowsMultipleSelection = asked.allowsMultipleSelection;
  panel.canChooseDirectories = asked.allowsDirectories;
  [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse answer) { done(answer == NSModalResponseOK ? panel.URLs : nil); }];
}

// ─── downloads, to the Downloads folder ─────────────────────────────────────

- (void)webView:(WKWebView *)web decidePolicyForNavigationResponse:(WKNavigationResponse *)answer decisionHandler:(void (^)(WKNavigationResponsePolicy))decide {
  NSString *how = [answer.response isKindOfClass:NSHTTPURLResponse.class] ? [(NSHTTPURLResponse *)answer.response valueForHTTPHeaderField:@"Content-Disposition"] : nil;
  decide(!answer.canShowMIMEType || [how.lowercaseString hasPrefix:@"attachment"] ? WKNavigationResponsePolicyDownload : WKNavigationResponsePolicyAllow);
}
- (void)webView:(WKWebView *)web navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)download { download.delegate = self; }
- (void)webView:(WKWebView *)web navigationResponse:(WKNavigationResponse *)answer didBecomeDownload:(WKDownload *)download { download.delegate = self; }

- (void)download:(WKDownload *)download decideDestinationUsingResponse:(NSURLResponse *)response suggestedFilename:(NSString *)name completionHandler:(void (^)(NSURL *))done {
  NSFileManager *files = NSFileManager.defaultManager;
  NSURL *folder = [files URLsForDirectory:NSDownloadsDirectory inDomains:NSUserDomainMask].firstObject, *to = nil;
  NSString *base = name.lastPathComponent.stringByDeletingPathExtension, *kind = name.pathExtension;
  for (int n = 1; !to || [files fileExistsAtPath:to.path]; n++) {
    NSString *one = n > 1 ? [NSString stringWithFormat:@"%@ %d", base, n] : base;
    to = [folder URLByAppendingPathComponent:kind.length ? [one stringByAppendingPathExtension:kind] : one];
  }
  [self.downloads setObject:to forKey:download];
  done(to);
}
- (void)downloadDidFinish:(WKDownload *)download {
  NSURL *to = [self.downloads objectForKey:download];
  [self.downloads removeObjectForKey:download];
  if (to) [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[ to ]];
}
- (void)download:(WKDownload *)download didFailWithError:(NSError *)error resumeData:(NSData *)data {
  [self.downloads removeObjectForKey:download];
  [[self alertOf:[@"It couldn't be downloaded: " stringByAppendingString:error.localizedDescription]] beginSheetModalForWindow:self.window completionHandler:nil];
}

@end

int main(void) {
  @autoreleasepool {
    static Studio *studio;
    studio = [Studio new];
    NSApplication *app = NSApplication.sharedApplication;
    [app setActivationPolicy:NSApplicationActivationPolicyRegular];
    app.delegate = studio;
    [app run];
  }
  return 0;
}
