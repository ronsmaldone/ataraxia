// Draws the app icon at every size macOS wants. Usage: icon <folder.iconset>
import AppKit
let out = CommandLine.arguments[1]
func color(_ h: Int) -> NSColor { NSColor(srgbRed: CGFloat(h >> 16) / 255, green: CGFloat(h >> 8 & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: 1) }
for (pt, scale) in [16, 32, 128, 256, 512].flatMap({ [($0, 1), ($0, 2)] }) {
    let px = pt * scale
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let t = NSAffineTransform(); t.scale(by: CGFloat(px) / 1024); t.concat()
    // A brass gear on leather, with a parchment dial and a tick.
    func disc(_ r: CGFloat) -> NSBezierPath { NSBezierPath(ovalIn: NSRect(x: 512 - r, y: 512 - r, width: r * 2, height: r * 2)) }
    let plate = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 186, yRadius: 186)
    NSGradient(starting: color(0x5a3a20), ending: color(0x26170c))!.draw(in: plate, angle: -90)
    let gear = NSBezierPath(), teeth = 12
    for k in 0..<teeth {
        for (f, r) in [(-0.27, 282.0), (-0.17, 356.0), (0.17, 356.0), (0.27, 282.0)] {
            let a = 2 * Double.pi * (Double(k) + f) / Double(teeth), p = NSPoint(x: 512 + r * cos(a), y: 512 + r * sin(a))
            if gear.isEmpty { gear.move(to: p) } else { gear.line(to: p) }
        }
    }
    gear.close()
    NSGradient(starting: color(0xf0d596), ending: color(0x9a6d2a))!.draw(in: gear, angle: -90)
    color(0x4d3410).setStroke(); gear.lineWidth = 10; gear.lineJoinStyle = .round; gear.stroke()
    color(0x6d4c1b).setFill(); disc(222).fill()
    NSGradient(starting: color(0xfbf3de), ending: color(0xe3d2a9))!.draw(in: disc(204), angle: -90)
    let tick = NSBezierPath(); tick.move(to: NSPoint(x: 412, y: 508)); tick.line(to: NSPoint(x: 484, y: 434)); tick.line(to: NSPoint(x: 616, y: 596))
    tick.lineWidth = 56; tick.lineCapStyle = .round; tick.lineJoinStyle = .round; color(0x4a2c12).setStroke(); tick.stroke()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(out)/icon_\(pt)x\(pt)\(scale == 2 ? "@2x" : "").png"))
}
