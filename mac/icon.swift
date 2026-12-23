// Draws the app icon at every size macOS wants. Usage: icon <folder.iconset>
import AppKit
let out = CommandLine.arguments[1]
func color(_ h: Int) -> NSColor { NSColor(srgbRed: CGFloat(h >> 16) / 255, green: CGFloat(h >> 8 & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: 1) }
for (pt, scale) in [16, 32, 128, 256, 512].flatMap({ [($0, 1), ($0, 2)] }) {
    let px = pt * scale
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let t = NSAffineTransform(); t.scale(by: CGFloat(px) / 1024); t.concat()
    color(0x22313a).setFill(); NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 186, yRadius: 186).fill()
    for (i, (c, w)) in [(0xd6402b, 330), (0xe2a01f, 250), (0x2f80b9, 170)].enumerated() {
        let y = CGFloat(662 - i * 196)
        color(c).setFill(); NSBezierPath(roundedRect: NSRect(x: 250, y: y, width: 132, height: 132), xRadius: 34, yRadius: 34).fill()
        NSColor(white: 1, alpha: i == 0 ? 0.95 : 0.75).setFill(); NSBezierPath(roundedRect: NSRect(x: 440, y: y + 40, width: CGFloat(w), height: 52), xRadius: 26, yRadius: 26).fill()
    }
    let tick = NSBezierPath(); tick.move(to: NSPoint(x: 284, y: 730)); tick.line(to: NSPoint(x: 308, y: 704)); tick.line(to: NSPoint(x: 350, y: 756))
    tick.lineWidth = 20; tick.lineCapStyle = .round; tick.lineJoinStyle = .round; NSColor.white.setStroke(); tick.stroke()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(out)/icon_\(pt)x\(pt)\(scale == 2 ? "@2x" : "").png"))
}
