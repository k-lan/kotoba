import CoreText
import SwiftUI
import UIKit

extension Color {
  init(light: UInt32, dark: UInt32) {
    self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
  }
}

private extension UIColor {
  convenience init(hex: UInt32) {
    self.init(
      red: CGFloat(hex >> 16 & 0xff) / 255, green: CGFloat(hex >> 8 & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
  }
}

struct Japanese: View {
  let parts: [Furigana]
  @ScaledMetric(relativeTo: .body) private var size = 18

  var body: some View {
    if parts.contains(where: { $0.reading != nil }) {
      RubyText(parts: parts, size: size)
    } else {
      Text(parts.map(\.text).joined()).font(.system(size: size)).lineSpacing(size * 0.3).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
    }
  }
}

private struct RubyText: UIViewRepresentable {
  let parts: [Furigana]
  let size: CGFloat

  func makeUIView(context: Context) -> RubyView { RubyView() }

  func updateUIView(_ view: RubyView, context: Context) {
    view.show(parts, size: size)
  }

  func sizeThatFits(_ proposal: ProposedViewSize, uiView: RubyView, context: Context) -> CGSize? {
    uiView.fitting(proposal.width ?? .greatestFiniteMagnitude)
  }
}

private final class RubyView: UIView {
  private let text = NSMutableAttributedString()

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .clear
    contentMode = .redraw
    isAccessibilityElement = true
    accessibilityTraits = .staticText
    registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: RubyView, _: UITraitCollection) in view.setNeedsDisplay() }
  }

  required init?(coder: NSCoder) { nil }

  func show(_ parts: [Furigana], size: CGFloat) {
    let style = NSMutableParagraphStyle()
    style.alignment = .center
    style.lineSpacing = size * 0.3
    text.setAttributedString(NSAttributedString())
    for part in parts {
      let piece = NSMutableAttributedString(string: part.text, attributes: [.font: UIFont.systemFont(ofSize: size), .paragraphStyle: style])
      if let reading = part.reading {
        let ruby = CTRubyAnnotationCreateWithAttributes(
          .auto, .auto, .before, reading as CFString, [kCTRubyAnnotationSizeFactorAttributeName: 0.5] as CFDictionary)
        piece.addAttribute(NSAttributedString.Key(kCTRubyAnnotationAttributeName as String), value: ruby, range: NSRange(location: 0, length: piece.length))
      }
      text.append(piece)
    }
    accessibilityLabel = parts.map(\.text).joined()
    invalidateIntrinsicContentSize()
    setNeedsDisplay()
  }

  func fitting(_ width: CGFloat) -> CGSize {
    let setter = CTFramesetterCreateWithAttributedString(text)
    let limit = CGSize(width: width, height: .greatestFiniteMagnitude)
    let found = CTFramesetterSuggestFrameSizeWithConstraints(setter, CFRange(), nil, limit, nil)
    return CGSize(width: min(width, found.width.rounded(.up)), height: found.height.rounded(.up) + 2)
  }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext(), text.length > 0 else { return }
    let ink = UIColor(Color.ink).resolvedColor(with: traitCollection).cgColor
    text.addAttribute(
      NSAttributedString.Key(kCTForegroundColorAttributeName as String), value: ink, range: NSRange(location: 0, length: text.length))
    context.textMatrix = .identity
    context.translateBy(x: 0, y: bounds.height)
    context.scaleBy(x: 1, y: -1)
    let setter = CTFramesetterCreateWithAttributedString(text)
    CTFrameDraw(CTFramesetterCreateFrame(setter, CFRange(), CGPath(rect: bounds, transform: nil), nil), context)
  }
}
