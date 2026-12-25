import AuthenticationServices
import SwiftUI

struct HomeView: View {
  @Environment(Library.self) private var library
  @Environment(\.webAuthenticationSession) private var browser
  @AppStorage("wordFirst") private var wordFirst = false
  @AppStorage("appearance") private var appearance = Appearance.system
  @State private var reviewing = false
  @State private var signingIn = false
  @State private var leaving = false

  var body: some View {
    NavigationStack {
      ScrollView {
        content
          .frame(maxWidth: .infinity)
          .containerRelativeFrame(.vertical)
      }
      .refreshable { library.sync() }
      .scrollBounceBehavior(.always)
      .background(Color.canvas)
      .toolbar { menu }
      .navigationDestination(isPresented: $reviewing) { ReviewView() }
      .confirmationDialog("まだ送信していない復習が\(Int(library.state.unsent))件あります。ログアウトすると失われます。", isPresented: $leaving, titleVisibility: .visible) {
        Button("ログアウト", role: .destructive) { Task { await library.signOut() } }
      }
    }
  }

  @ViewBuilder private var content: some View {
    let state = library.state
    if state.ready {
      VStack(spacing: 28) {
        VStack(spacing: 6) {
          Text("残り").foregroundStyle(Color.subtle)
          HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(Int(state.due), format: .number)
              .font(.system(size: 88, weight: .semibold, design: .rounded))
              .monospacedDigit()
              .contentTransition(.numericText())
              .foregroundStyle(Color.oak)
            Text("枚").font(.title2)
          }
          .accessibilityElement(children: .combine)
          .accessibilityIdentifier("due")
          Text("今日の復習 \(Int(state.reviewed))回").foregroundStyle(Color.subtle)
        }
        if state.due > 0 {
          Button { reviewing = true } label: {
            Text("復習を始める").font(.headline).foregroundStyle(Color.onOak).frame(maxWidth: 260).padding(.vertical, 8)
          }
          .buttonStyle(.borderedProminent)
          .buttonBorderShape(.capsule)
        } else {
          NextReview(wake: state.wake)
        }
        status
      }
      .animation(.default, value: state.due)
    } else if library.isSignedIn {
      if library.connection == .offline || library.connection == .failed {
        ContentUnavailableView {
          Label("接続できませんでした", systemImage: "wifi.slash")
        } actions: {
          Button("もう一度試す") { library.sync() }
        }
      } else {
        ProgressView("復習を準備しています…")
      }
    } else {
      VStack(spacing: 20) {
        Text("復習").font(.largeTitle.bold())
        signIn
      }
    }
  }

  private var signIn: some View {
    Button("パスキーでログイン") {
      signingIn = true
      Task {
        await library.signIn { page in
          try await browser.authenticate(
            using: page, callback: .customScheme(Server.scheme), preferredBrowserSession: .ephemeral, additionalHeaderFields: [:])
        }
        signingIn = false
      }
    }
    .buttonStyle(.bordered)
    .buttonBorderShape(.capsule)
    .disabled(signingIn)
  }

  @ViewBuilder private var status: some View {
    let state = library.state
    VStack(spacing: 10) {
      if !library.isSignedIn {
        Text("ログインすると復習を同期できます。")
        signIn
      } else {
        switch library.connection {
        case .offline: Label("オフライン", systemImage: "wifi.slash")
        case .failed: Label("同期できませんでした", systemImage: "exclamationmark.arrow.circlepath")
        case .idle, .syncing: EmptyView()
        }
      }
      if state.unsent > 0 { Text("未送信 \(Int(state.unsent))件") }
      if library.mediaLeft > 0 {
        let done = library.mediaTotal - library.mediaLeft
        ProgressView(value: Double(done), total: Double(library.mediaTotal)) {
          Text("音声と画像を保存中 \(done)/\(library.mediaTotal)")
        }
        .frame(maxWidth: 240)
      } else {
        Label("オフラインで復習できます", systemImage: "checkmark.circle")
      }
    }
    .font(.footnote)
    .foregroundStyle(Color.subtle)
    .multilineTextAlignment(.center)
  }

  @ToolbarContentBuilder private var menu: some ToolbarContent {
    ToolbarItem(placement: .topBarTrailing) {
      Menu("メニュー", systemImage: "line.3.horizontal") {
        Button("復習リストを更新", systemImage: "arrow.clockwise") { library.sync() }
        PromptPicker(wordFirst: $wordFirst)
        Picker("外観", systemImage: "circle.lefthalf.filled", selection: $appearance) {
          ForEach(Appearance.allCases, id: \.self) { Text($0.label) }
        }
        .pickerStyle(.menu)
        if library.isSignedIn {
          Button("ログアウト", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
            if library.state.unsent > 0 { leaving = true } else { Task { await library.signOut() } }
          }
        }
      }
      .tint(.ink)
    }
  }
}

struct PromptPicker: View {
  @Binding var wordFirst: Bool

  var body: some View {
    Picker("音声付きカード", systemImage: "speaker.wave.2", selection: $wordFirst) {
      Text("音声から").tag(false)
      Text("単語から").tag(true)
    }
    .pickerStyle(.menu)
  }
}
