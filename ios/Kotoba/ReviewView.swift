import SwiftUI

struct ReviewView: View {
  @Environment(Library.self) private var library
  @Environment(\.scenePhase) private var phase
  @AppStorage("wordFirst") private var wordFirst = false
  @State private var player = Player()
  @State private var image: UIImage?
  @State private var mark: Mark?
  @State private var deleting = false

  private struct Mark: Equatable {
    let id = UUID()
    let correct: Bool
  }

  private var state: ReviewState { library.state }

  var body: some View {
    GeometryReader { screen in
      ScrollView {
        Group {
          if let card = state.card {
            face(card)
              .id(card.key + (state.shown ? "-answer" : ""))
              .transition(.opacity)
          } else {
            finished
          }
        }
        .padding(.horizontal, 24)
        .padding(.vertical, 16)
        .frame(maxWidth: .infinity, minHeight: screen.size.height)
        .contentShape(.rect)
        .onTapGesture { place in tap(left: place.x < screen.size.width / 2) }
      }
      .scrollBounceBehavior(.basedOnSize)
    }
    .animation(.easeOut(duration: 0.18), value: state.card?.key)
    .animation(.easeOut(duration: 0.18), value: state.shown)
    .background(Color.canvas)
    .safeAreaInset(edge: .bottom) { actions }
    .overlay { feedback }
    .navigationTitle("残り\(Int(state.due))枚")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar { tools }
    .alert("カードを削除しますか？", isPresented: $deleting) {
      Button("削除", role: .destructive) { remove(.delete) }
      if let card = state.card, !card.target.isEmpty {
        Button("削除して未習得にする", role: .destructive) { remove(.forget) }
      }
      Button("キャンセル", role: .cancel) {}
    } message: {
      Text("ウェブサイトの「削除したカード」からいつでも元に戻せます。")
    }
    .task(id: state.card?.key) { await load() }
    .onChange(of: state.shown) { if state.shown { player.play() } }
    .onChange(of: phase) {
      if phase == .active { library.resume() } else {
        library.pause()
        player.stop()
      }
    }
    .onAppear { library.resume() }
    .onDisappear {
      library.pause()
      player.clear()
    }
    .sensoryFeedback(trigger: mark) { _, mark in
      mark.map { $0.correct ? .impact(weight: .light) : .impact(weight: .medium) }
    }
  }

  private func load() async {
    player.clear()
    image = nil
    guard let card = state.card else { return }
    async let picture = library.media(card.image)
    let sound = await library.media(card.audio)
    guard !Task.isCancelled else { return }
    let playable = sound.map { player.load($0) } ?? false
    if card.prompt == .audio, !playable { library.readInstead() }
    if playable, card.prompt == .audio || state.shown, player.play() { library.heard() }
    let file = await picture
    guard !Task.isCancelled else { return }
    image = file.flatMap { UIImage(contentsOfFile: $0.path(percentEncoded: false)) }
  }

  private func tap(left: Bool) {
    guard state.card != nil else { return }
    if !state.shown { library.flip() } else { grade(correct: !left) }
  }

  private func grade(correct: Bool) {
    player.stop()
    mark = Mark(correct: correct)
    library.grade(correct: correct)
  }

  private func replay() {
    library.replayed(seeking: false)
    if player.play() { library.heard() }
  }

  @ViewBuilder private func face(_ card: ReviewCard) -> some View {
    if state.shown {
      answer(card)
    } else {
      switch card.prompt {
      case .audio: listening
      case .written: written(card)
      case .text:
        Text(card.before)
          .font(.system(size: 44))
          .minimumScaleFactor(0.6)
          .multilineTextAlignment(.center)
          .accessibilityIdentifier("front")
      }
    }
  }

  private var listening: some View {
    VStack(spacing: 20) {
      Wave(player: player)
      SeekBar(player: player) { library.replayed(seeking: true) }.frame(maxWidth: 256)
      Button("例文を再生", systemImage: "arrow.clockwise", action: replay)
        .labelStyle(.iconOnly)
        .font(.title2)
        .foregroundStyle(Color.subtle)
        .frame(width: 44, height: 44)
        .disabled(!player.isLoaded)
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("listening")
  }

  private func written(_ card: ReviewCard) -> some View {
    VStack(alignment: .leading, spacing: 24) {
      Text("書き言葉").font(.footnote).foregroundStyle(Color.subtle)
      Rectangle().fill(Color.oakSoft).frame(height: 1)
      (Text(card.before) + Text(card.word).underline(color: .oak) + Text(card.after))
        .font(.custom("HiraMinProN-W3", size: 26, relativeTo: .title))
        .lineSpacing(16)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityIdentifier("front")
    }
    .padding(24)
    .frame(maxWidth: 544, alignment: .leading)
    .background(Color.surface, in: .rect(cornerRadius: 12))
  }

  private func answer(_ card: ReviewCard) -> some View {
    VStack(spacing: 24) {
      if let image {
        Color.surface
          .aspectRatio(16 / 9, contentMode: .fit)
          .overlay { Image(uiImage: image).resizable().scaledToFill() }
          .frame(maxWidth: 300)
          .clipShape(.rect(cornerRadius: 12))
          .accessibilityHidden(true)
      }
      if player.isLoaded {
        HStack(spacing: 4) {
          Button("例文を再生", systemImage: "play.fill", action: replay)
            .labelStyle(.iconOnly)
            .font(.title3)
            .frame(width: 44, height: 44)
          SeekBar(player: player) { library.replayed(seeking: true) }
        }
        .frame(maxWidth: 300)
      }
      Text(card.sentence)
        .font(.title2)
        .lineSpacing(6)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityIdentifier("sentence")
      VStack(spacing: 10) {
        if !card.target.isEmpty { Text(card.target).font(.largeTitle).foregroundStyle(Color.oak) }
        Japanese(parts: card.definition)
        if !card.kanji.isEmpty { meanings(card.kanji) }
      }
    }
    .frame(maxWidth: 672)
    .accessibilityElement(children: .contain)
    .accessibilityAction(named: "正解") { grade(correct: true) }
    .accessibilityAction(named: "もう一度") { grade(correct: false) }
  }

  private func meanings(_ kanji: [KanjiMeaning]) -> some View {
    VStack(spacing: 4) {
      ForEach(kanji, id: \.kanji) { item in
        Text(item.kanji).foregroundStyle(Color.ink) + Text("  " + item.meaning).foregroundStyle(Color.subtle)
      }
    }
    .font(.callout)
    .multilineTextAlignment(.center)
    .padding(.top, 8)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("kanji")
  }

  private var finished: some View {
    VStack(spacing: 10) {
      Text("復習完了").font(.largeTitle).foregroundStyle(Color.oak)
      Text("今日の復習 \(Int(state.reviewed))回")
      NextReview(wake: state.wake)
    }
  }

  @ViewBuilder private var actions: some View {
    if state.shown, let card = state.card, card.removable {
      HStack(spacing: 8) {
        Button("知っている") { remove(.known) }
        Button("却下") { remove(.reject) }
      }
      .buttonStyle(.bordered)
      .buttonBorderShape(.capsule)
      .tint(.subtle)
      .padding(.bottom, 8)
    }
  }

  private func remove(_ removal: PhoneRemoval) {
    player.stop()
    library.remove(removal)
  }

  @ViewBuilder private var feedback: some View {
    if let mark {
      Image(systemName: mark.correct ? "checkmark" : "xmark")
        .font(.system(size: 72, weight: .semibold))
        .foregroundStyle(mark.correct ? Color.leaf : Color.danger)
        .transition(.opacity)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .task(id: mark) {
          try? await Task.sleep(for: .milliseconds(450))
          if !Task.isCancelled { withAnimation { self.mark = nil } }
        }
    }
  }

  @ToolbarContentBuilder private var tools: some ToolbarContent {
    ToolbarItemGroup(placement: .topBarTrailing) {
      Button("直前の操作を取り消す", systemImage: "arrow.uturn.backward") {
        player.stop()
        library.undo()
      }
      .disabled(!state.undoable)
      .tint(.ink)
      Menu("メニュー", systemImage: "line.3.horizontal") {
        if state.shown { Button("カードを削除", systemImage: "trash", role: .destructive) { deleting = true } }
        PromptPicker(wordFirst: $wordFirst)
      }
      .tint(.ink)
    }
  }
}

struct NextReview: View {
  let wake: Double?

  var body: some View {
    if let wake {
      Text("次の復習 · \(Date(timeIntervalSince1970: wake / 1000).formatted(.dateTime.month().day().hour().minute().locale(Locale(identifier: "ja_JP"))))")
        .foregroundStyle(Color.subtle)
    }
  }
}

private struct Wave: View {
  let player: Player

  var body: some View {
    HStack(spacing: 5) {
      ForEach(0..<Spectrum.bands, id: \.self) { band in
        Capsule().fill(Color.oak).frame(width: 4, height: 4 + 48 * player.level(band))
      }
    }
    .frame(height: 56)
    .accessibilityElement()
    .accessibilityLabel("聞き取り")
  }
}

private struct SeekBar: View {
  let player: Player
  let seeked: () -> Void
  @State private var dragged: Double?

  var body: some View {
    GeometryReader { space in
      ZStack(alignment: .leading) {
        Capsule().fill(Color.track)
        Capsule().fill(Color.oak).frame(width: space.size.width * (dragged ?? player.fraction))
      }
      .frame(height: 6)
      .frame(maxHeight: .infinity)
      .contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 0)
          .onChanged {
            player.stop()
            dragged = min(1, max(0, $0.location.x / max(1, space.size.width)))
          }
          .onEnded { _ in
            seeked()
            player.play(from: dragged ?? 0)
            dragged = nil
          })
    }
    .frame(height: 44)
    .disabled(!player.isLoaded)
    .accessibilityElement()
    .accessibilityLabel("音声の再生位置")
    .accessibilityValue(Text(player.fraction, format: .percent.precision(.fractionLength(0))))
    .accessibilityAdjustableAction { direction in
      let next = player.fraction + (direction == .increment ? 0.1 : -0.1)
      seeked()
      player.play(from: next)
    }
  }
}
