// Regenerates scripts/dev-site/icons/*.png: the public/ PWA icons with an orange "DEV" sticker.
// Run from packages/core: swift scripts/dev-site/make-dev-icons.swift   (macOS, no dependencies)
import AppKit

let names = ["pwa-192x192.png", "pwa-512x512.png"]
for name in names {
  guard let src = NSBitmapImageRep(data: try! Data(contentsOf: URL(fileURLWithPath: "public/\(name)"))) else { fatalError(name) }
  let w = src.pixelsWide, h = src.pixelsHigh
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  rep.size = NSSize(width: w, height: h)
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  let W = CGFloat(w), H = CGFloat(h)
  src.draw(in: NSRect(x: 0, y: 0, width: W, height: H))
  // sticker: centered pill in the lower part, kept inside the maskable safe zone
  let pill = NSRect(x: W * 0.13, y: H * 0.10, width: W * 0.74, height: H * 0.28)
  let path = NSBezierPath(roundedRect: pill, xRadius: pill.height * 0.28, yRadius: pill.height * 0.28)
  NSColor(red: 0.96, green: 0.42, blue: 0.0, alpha: 1).setFill(); path.fill()
  NSColor.white.setStroke(); path.lineWidth = W * 0.012; path.stroke()
  let font = NSFont.systemFont(ofSize: pill.height * 0.72, weight: .heavy)
  let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: NSColor.white, .kern: pill.height * 0.04]
  let s = NSAttributedString(string: "DEV", attributes: attrs)
  let sz = s.size()
  s.draw(at: NSPoint(x: pill.midX - sz.width / 2, y: pill.midY - sz.height / 2))
  NSGraphicsContext.restoreGraphicsState()
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "scripts/dev-site/icons/\(name)"))
}
