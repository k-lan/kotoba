import SwiftUI

enum Appearance: String, CaseIterable {
  case system, light, dark

  var label: String {
    switch self {
    case .system: "システム"
    case .light: "ライト"
    case .dark: "ダーク"
    }
  }

  var scheme: ColorScheme? {
    switch self {
    case .system: nil
    case .light: .light
    case .dark: .dark
    }
  }
}

@main struct KotobaApp: App {
  @State private var library = KotobaApp.open()
  @AppStorage("appearance") private var appearance = Appearance.system

  private static func open() -> Result<Library, any Error> {
    do { return .success(try Library()) } catch { return .failure(error) }
  }

  var body: some Scene {
    WindowGroup {
      Group {
        switch library {
        case .success(let library): RootView().environment(library)
        case .failure(let error): ContentUnavailableView("開けませんでした", systemImage: "exclamationmark.triangle", description: Text(error.localizedDescription))
        }
      }
      .tint(.oak)
      .foregroundStyle(Color.ink)
      .preferredColorScheme(appearance.scheme)
      .environment(\.locale, Locale(identifier: "ja_JP"))
    }
  }
}

struct RootView: View {
  @Environment(Library.self) private var library
  @Environment(\.scenePhase) private var phase
  @AppStorage("wordFirst") private var wordFirst = false

  var body: some View {
    @Bindable var library = library
    HomeView()
      .onChange(of: wordFirst, initial: true) { library.setWordFirst(wordFirst) }
      .onChange(of: phase, initial: true) {
        guard phase == .active else { return }
        library.refresh()
        library.sync()
      }
      .task(id: library.state.wake) {
        guard let wake = library.state.wake else { return }
        let left = wake / 1000 - Date.now.timeIntervalSince1970
        try? await Task.sleep(for: .seconds(max(1, left + 0.25)))
        if !Task.isCancelled { library.refresh() }
      }
      .alert("お知らせ", isPresented: Binding { library.notice != nil } set: { if !$0 { library.notice = nil } }) {
        Button("OK") {}
      } message: {
        Text(library.notice ?? "")
      }
  }
}
