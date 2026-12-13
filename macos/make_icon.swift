import AppKit
import CoreGraphics
import Foundation

// Renders an editorial, Notion/Craft-inspired macOS squircle icon with exact pixel dimensions.
func renderIconRep(size: Int) -> NSBitmapImageRep {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: size,
        pixelsHigh: size,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    rep.size = NSSize(width: size, height: size)

    NSGraphicsContext.saveGraphicsState()
    guard let nsCtx = NSGraphicsContext(bitmapImageRep: rep) else {
        NSGraphicsContext.restoreGraphicsState()
        return rep
    }
    NSGraphicsContext.current = nsCtx
    let ctx = nsCtx.cgContext
    let s = CGFloat(size)
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)

    // macOS standard icon inset (~10% padding around squircle)
    let inset = s * 0.095
    let cardRect = CGRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let cornerRadius = cardRect.width * 0.225
    let cardPath = CGPath(roundedRect: cardRect, cornerWidth: cornerRadius, cornerHeight: cornerRadius, transform: nil)

    // Soft outer ambient shadow
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.018), blur: s * 0.045, color: NSColor(white: 0, alpha: 0.22).cgColor)
    ctx.addPath(cardPath)
    ctx.setFillColor(NSColor(calibratedRed: 0.965, green: 0.961, blue: 0.945, alpha: 1.0).cgColor)
    ctx.fillPath()
    ctx.restoreGState()

    // Warm stone-to-charcoal background gradient inside squircle
    ctx.saveGState()
    ctx.addPath(cardPath)
    ctx.clip()

    let colors = [
        NSColor(calibratedRed: 0.17, green: 0.165, blue: 0.155, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 0.115, green: 0.112, blue: 0.106, alpha: 1.0).cgColor,
    ] as CFArray
    let space = CGColorSpaceCreateDeviceRGB()
    if let grad = CGGradient(colorsSpace: space, colors: colors, locations: [0.0, 1.0]) {
        ctx.drawLinearGradient(
            grad,
            start: CGPoint(x: cardRect.midX, y: cardRect.maxY),
            end: CGPoint(x: cardRect.midX, y: cardRect.minY),
            options: []
        )
    }

    // Subtle warm radial glow at top-left
    let glowColors = [
        NSColor(calibratedRed: 0.98, green: 0.95, blue: 0.88, alpha: 0.12).cgColor,
        NSColor(calibratedRed: 0.98, green: 0.95, blue: 0.88, alpha: 0.0).cgColor,
    ] as CFArray
    if let glow = CGGradient(colorsSpace: space, colors: glowColors, locations: [0.0, 1.0]) {
        ctx.drawRadialGradient(
            glow,
            startCenter: CGPoint(x: cardRect.minX + cardRect.width * 0.25, y: cardRect.maxY - cardRect.height * 0.2),
            startRadius: 0,
            endCenter: CGPoint(x: cardRect.minX + cardRect.width * 0.25, y: cardRect.maxY - cardRect.height * 0.2),
            endRadius: cardRect.width * 0.72,
            options: []
        )
    }

    // Back stacked sheet (depth cue)
    let backW = cardRect.width * 0.56
    let backH = cardRect.height * 0.64
    let backRect = CGRect(
        x: cardRect.midX - backW * 0.44,
        y: cardRect.midY - backH * 0.52,
        width: backW,
        height: backH
    )
    let backPath = CGPath(roundedRect: backRect, cornerWidth: s * 0.042, cornerHeight: s * 0.042, transform: nil)
    ctx.setFillColor(NSColor(calibratedRed: 0.86, green: 0.85, blue: 0.82, alpha: 0.24).cgColor)
    ctx.addPath(backPath)
    ctx.fillPath()

    // Foreground warm ivory note page
    let pageW = cardRect.width * 0.58
    let pageH = cardRect.height * 0.66
    let pageRect = CGRect(
        x: cardRect.midX - pageW * 0.52,
        y: cardRect.midY - pageH * 0.48,
        width: pageW,
        height: pageH
    )
    let pagePath = CGPath(roundedRect: pageRect, cornerWidth: s * 0.045, cornerHeight: s * 0.045, transform: nil)

    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.014), blur: s * 0.036, color: NSColor(white: 0, alpha: 0.35).cgColor)
    ctx.addPath(pagePath)
    ctx.setFillColor(NSColor(calibratedRed: 0.99, green: 0.988, blue: 0.976, alpha: 1.0).cgColor)
    ctx.fillPath()
    ctx.restoreGState()

    // Editorial Indigo Bookmark Ribbon at top-right of the note page
    let ribW = pageRect.width * 0.145
    let ribH = pageRect.height * 0.23
    let ribX = pageRect.maxX - pageRect.width * 0.23
    let ribTop = pageRect.maxY
    let ribBottom = ribTop - ribH
    let ribNotch = ribH * 0.24

    ctx.saveGState()
    ctx.addPath(pagePath)
    ctx.clip()
    let ribPath = CGMutablePath()
    ribPath.move(to: CGPoint(x: ribX, y: ribTop))
    ribPath.addLine(to: CGPoint(x: ribX + ribW, y: ribTop))
    ribPath.addLine(to: CGPoint(x: ribX + ribW, y: ribBottom))
    ribPath.addLine(to: CGPoint(x: ribX + ribW * 0.5, y: ribBottom + ribNotch))
    ribPath.addLine(to: CGPoint(x: ribX, y: ribBottom))
    ribPath.closeSubpath()
    ctx.addPath(ribPath)
    ctx.setFillColor(NSColor(calibratedRed: 0.18, green: 0.42, blue: 0.90, alpha: 1.0).cgColor)
    ctx.fillPath()
    ctx.restoreGState()

    // Crisp minimal typography lines on the page
    let padX = pageRect.minX + pageRect.width * 0.14
    let maxLineW = pageRect.width * 0.72
    let titleH = pageRect.height * 0.068
    let lineH = pageRect.height * 0.042

    // Title bar
    let titleRect = CGRect(x: padX, y: pageRect.maxY - pageRect.height * 0.28, width: maxLineW * 0.62, height: titleH)
    ctx.setFillColor(NSColor(calibratedRed: 0.18, green: 0.176, blue: 0.165, alpha: 0.92).cgColor)
    ctx.addPath(CGPath(roundedRect: titleRect, cornerWidth: titleH * 0.45, cornerHeight: titleH * 0.45, transform: nil))
    ctx.fillPath()

    // Body lines
    let lineSpecs: [(CGFloat, CGFloat)] = [
        (0.43, 0.95),
        (0.55, 0.84),
        (0.67, 0.90),
        (0.79, 0.58),
    ]
    ctx.setFillColor(NSColor(calibratedRed: 0.42, green: 0.41, blue: 0.39, alpha: 0.34).cgColor)
    for (yFrac, wFrac) in lineSpecs {
        let r = CGRect(x: padX, y: pageRect.maxY - pageRect.height * yFrac, width: maxLineW * wFrac, height: lineH)
        ctx.addPath(CGPath(roundedRect: r, cornerWidth: lineH * 0.45, cornerHeight: lineH * 0.45, transform: nil))
        ctx.fillPath()
    }

    // Subtle glass top highlight rim on squircle
    ctx.addPath(cardPath)
    ctx.setStrokeColor(NSColor(white: 1.0, alpha: 0.14).cgColor)
    ctx.setLineWidth(max(1.0, s * 0.004))
    ctx.strokePath()
    ctx.restoreGState()

    NSGraphicsContext.restoreGraphicsState()
    return rep
}

func pngData(_ rep: NSBitmapImageRep) throws -> Data {
    guard let data = rep.representation(using: .png, properties: [:]) else {
        throw NSError(domain: "MakeIcon", code: 1, userInfo: [NSLocalizedDescriptionKey: "Failed to encode PNG"])
    }
    return data
}

func appendUInt32BE(_ data: inout Data, _ value: UInt32) {
    var be = value.bigEndian
    withUnsafeBytes(of: &be) { data.append(contentsOf: $0) }
}

let args = CommandLine.arguments
let outPath = args.count > 1 ? args[1] : "AppIcon.icns"
let outURL = URL(fileURLWithPath: outPath)

// Standard Apple PNG-encoded ICNS OSTypes covering 16px through 1024px (1x & 2x Retina)
let icnsEntries: [(String, Int)] = [
    ("icp4", 16),   // 16x16
    ("ic11", 32),   // 16x16@2x
    ("icp5", 32),   // 32x32
    ("ic12", 64),   // 32x32@2x
    ("icp6", 64),   // 64x64
    ("ic07", 128),  // 128x128
    ("ic13", 256),  // 128x128@2x
    ("ic08", 256),  // 256x256
    ("ic14", 512),  // 256x256@2x
    ("ic09", 512),  // 512x512
    ("ic10", 1024), // 512x512@2x
]

var renderedCache: [Int: Data] = [:]
var body = Data()

for (tag, px) in icnsEntries {
    let png: Data
    if let cached = renderedCache[px] {
        png = cached
    } else {
        let rep = renderIconRep(size: px)
        png = try pngData(rep)
        renderedCache[px] = png
    }
    body.append(contentsOf: tag.utf8)
    appendUInt32BE(&body, UInt32(8 + png.count))
    body.append(png)
}

var icns = Data()
icns.append(contentsOf: "icns".utf8)
appendUInt32BE(&icns, UInt32(8 + body.count))
icns.append(body)

try icns.write(to: outURL)
print("Generated AppIcon.icns (\(icns.count) bytes) at \(outURL.path)")
