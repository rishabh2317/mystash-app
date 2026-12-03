import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController, UITextViewDelegate {
  private var url: String?
  private var saving = false
  private var checks: [UILabel] = [], symbols: [UILabel] = []
  private var choiceButtons: [UIButton] = []
  private var palette: [String: String] = [:]
  private var glyphs: [String: Int] = [:]
  private var bodyFont = UIFont.preferredFont(forTextStyle: .body)
  private var chipFont = UIFont.preferredFont(forTextStyle: .caption1)
  private let message = UILabel(), note = UITextView(), save = UIButton(type: .system), cancel = UIButton(type: .system)
  private let placeholder = UILabel()
  private func color(_ key: String) -> UIColor {
    guard let value = palette[key] else { return .label }
    if value.hasPrefix("rgba(") {
      let values = value.dropFirst(5).dropLast().split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
      if values.count == 4 { return UIColor(red: CGFloat(values[0])/255, green: CGFloat(values[1])/255, blue: CGFloat(values[2])/255, alpha: CGFloat(values[3])) }
    }
    guard let rgb = UInt32(value.dropFirst(), radix: 16) else { return .label }
    return UIColor(red: CGFloat((rgb >> 16) & 255)/255, green: CGFloat((rgb >> 8) & 255)/255, blue: CGFloat(rgb & 255)/255, alpha: 1)
  }
  private func glyph(_ name: String) -> String {
    guard let code = glyphs[name], let scalar = UnicodeScalar(code) else { return "" }
    return String(scalar)
  }
  override func viewDidLoad() {
    super.viewDidLoad()
    let themeURL = Bundle.main.url(forResource: "share-theme", withExtension: "json")
    let themes = themeURL.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
    let group = Bundle.main.object(forInfoDictionaryKey: "MystashShareAppGroup") as? String
    let mode = group.flatMap { UserDefaults(suiteName: $0)?.string(forKey: "themeMode") } ?? themes["defaultMode"] as? String ?? "titanium"
    let theme = themes[mode] as? [String: Any] ?? [:]
    palette = theme["color"] as? [String: String] ?? [:]; glyphs = themes["icons"] as? [String: Int] ?? [:]
    let sizes = theme["fontSize"] as? [String: Double] ?? [:], space = theme["space"] as? [String: Double] ?? [:]
    let radii = theme["radius"] as? [String: Double] ?? [:]
    func gap(_ key: String) -> CGFloat { CGFloat(space[key] ?? 0) }
    func font(_ role: String, face: String = "Inter-Regular") -> UIFont {
      UIFontMetrics(forTextStyle: role == "headline" ? .headline : .body).scaledFont(for: UIFont(name: face, size: CGFloat(sizes[role] ?? 15)) ?? .preferredFont(forTextStyle: .body))
    }
    bodyFont = font("body"); chipFont = font("caption", face: "Inter-SemiBold")
    func label(_ value: String, role: String = "body", muted: Bool = false) -> UILabel {
      let result = UILabel(); result.text = value; result.font = font(role); result.numberOfLines = 0
      result.textColor = color(muted ? "textMuted" : "text"); result.adjustsFontForContentSizeCategory = true
      return result
    }
    func icon(_ name: String, foreground: UIColor) -> UILabel {
      let result = UILabel(); result.text = glyph(name); result.font = UIFont(name: "Ionicons", size: gap("lg"))
      result.textColor = foreground; result.textAlignment = .center; result.isAccessibilityElement = false
      return result
    }
    overrideUserInterfaceStyle = mode == "titanium" ? .light : .dark
    view.backgroundColor = UIColor.black.withAlphaComponent(0.55)
    let scroll = UIScrollView(); scroll.translatesAutoresizingMaskIntoConstraints = false; scroll.keyboardDismissMode = .interactive
    view.addSubview(scroll)
    NSLayoutConstraint.activate([scroll.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
      scroll.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor), scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
      scroll.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor)])
    let viewport = UIView(); viewport.translatesAutoresizingMaskIntoConstraints = false; scroll.addSubview(viewport)
    NSLayoutConstraint.activate([viewport.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor), viewport.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
      viewport.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor), viewport.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor),
      viewport.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor), viewport.heightAnchor.constraint(greaterThanOrEqualTo: scroll.frameLayoutGuide.heightAnchor)])
    let preferredHeight = viewport.heightAnchor.constraint(equalTo: scroll.frameLayoutGuide.heightAnchor)
    preferredHeight.priority = .defaultLow; preferredHeight.isActive = true
    let card = UIStackView(); card.axis = .vertical; card.spacing = gap("sm"); card.translatesAutoresizingMaskIntoConstraints = false
    card.isLayoutMarginsRelativeArrangement = true
    card.layer.cornerRadius = CGFloat(radii["xxl"] ?? 22)
    card.layoutMargins = UIEdgeInsets(top: 8, left: 16, bottom: 12, right: 16)
    card.backgroundColor = color("sheet")
    card.layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]
    card.layer.cornerCurve = .continuous
    viewport.addSubview(card)
    NSLayoutConstraint.activate([card.leadingAnchor.constraint(equalTo: viewport.leadingAnchor),
      card.trailingAnchor.constraint(equalTo: viewport.trailingAnchor), card.bottomAnchor.constraint(equalTo: viewport.bottomAnchor),
      card.topAnchor.constraint(greaterThanOrEqualTo: viewport.topAnchor)])
    // Continue the sheet color through the home indicator when the keyboard is closed.
    let foot = UIView(); foot.backgroundColor = color("sheet"); foot.translatesAutoresizingMaskIntoConstraints = false
    view.insertSubview(foot, belowSubview: scroll)
    NSLayoutConstraint.activate([foot.leadingAnchor.constraint(equalTo: scroll.leadingAnchor), foot.trailingAnchor.constraint(equalTo: scroll.trailingAnchor),
      foot.topAnchor.constraint(equalTo: scroll.bottomAnchor), foot.bottomAnchor.constraint(equalTo: view.bottomAnchor)])

    let grabberRow = UIStackView(); grabberRow.axis = .vertical; grabberRow.alignment = .center
    let grabber = UIView(); grabber.backgroundColor = color("textMuted").withAlphaComponent(0.45); grabber.layer.cornerRadius = 2
    grabber.widthAnchor.constraint(equalToConstant: 38).isActive = true; grabber.heightAnchor.constraint(equalToConstant: 4).isActive = true
    grabberRow.addArrangedSubview(grabber); card.addArrangedSubview(grabberRow)
    let header = UIStackView(); header.axis = .horizontal; header.spacing = 10; header.alignment = .center
    let badge = UIImageView(image: UIImage(named: "share-icon")); badge.layer.cornerRadius = 10; badge.clipsToBounds = true
    badge.widthAnchor.constraint(equalToConstant: 32).isActive = true; badge.heightAnchor.constraint(equalTo: badge.widthAnchor).isActive = true
    let title = label("Save to Mystash"); title.font = font("title", face: "Inter-Bold"); title.accessibilityTraits.insert(.header)
    cancel.setImage(UIImage(systemName: "xmark"), for: .normal); cancel.tintColor = color("text"); cancel.accessibilityLabel = "Close"
    cancel.widthAnchor.constraint(equalToConstant: 44).isActive = true; cancel.heightAnchor.constraint(equalToConstant: 44).isActive = true
    cancel.addTarget(self, action: #selector(close), for: .touchUpInside)
    [badge,title,cancel].forEach(header.addArrangedSubview); card.addArrangedSubview(header)
    let choices = UIStackView(); choices.spacing = 10
    let tileRow = UIStackView(); tileRow.axis = .vertical; tileRow.alignment = .center; tileRow.addArrangedSubview(choices)
    for (index, name) in ["Products", "Places"].enumerated() {
      let button = UIButton(type: .custom); button.accessibilityLabel = name; button.isSelected = true
      button.layer.cornerRadius = 14; button.layer.cornerCurve = .continuous; button.layer.borderWidth = 1
      button.widthAnchor.constraint(equalToConstant: 88).isActive = true; button.heightAnchor.constraint(equalTo: button.widthAnchor).isActive = true
      let stack = UIStackView(); stack.axis = .vertical; stack.alignment = .center; stack.spacing = 4
      stack.translatesAutoresizingMaskIntoConstraints = false; stack.isUserInteractionEnabled = false; stack.accessibilityElementsHidden = true
      let symbol = icon(index == 0 ? "cube-outline" : "location-outline", foreground: color("selectionInk"))
      symbol.font = UIFont(name: "Ionicons", size: 25)
      let caption = label(name, role: "caption"); caption.font = chipFont
      stack.addArrangedSubview(symbol); stack.addArrangedSubview(caption); button.addSubview(stack)
      let check = icon("checkmark", foreground: color("selectionInk")); check.font = UIFont(name: "Ionicons", size: 17)
      check.translatesAutoresizingMaskIntoConstraints = false; button.addSubview(check)
      NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo: button.centerXAnchor),
        stack.centerYAnchor.constraint(equalTo: button.centerYAnchor),
        stack.widthAnchor.constraint(lessThanOrEqualTo: button.widthAnchor, constant: -4),
        check.topAnchor.constraint(equalTo: button.topAnchor, constant: 4), check.trailingAnchor.constraint(equalTo: button.trailingAnchor, constant: -5)])
      button.addTarget(self, action: #selector(selectChoice(_:)), for: .touchUpInside)
      choiceButtons.append(button); checks.append(check); symbols.append(symbol); choices.addArrangedSubview(button)
    }
    card.addArrangedSubview(tileRow)
    note.delegate = self; note.font = bodyFont; note.textColor = color("text"); note.backgroundColor = color("sheet")
    note.adjustsFontForContentSizeCategory = true; note.layer.borderWidth = 1; note.layer.borderColor = color("border").cgColor
    note.layer.cornerRadius = 10; note.textContainerInset = UIEdgeInsets(top: 12,left: 8,bottom: 8,right: 8)
    note.accessibilityLabel = "Add a note (optional)"; note.heightAnchor.constraint(equalToConstant: 46).isActive = true
    placeholder.text = note.accessibilityLabel; placeholder.textColor = color("textMuted"); placeholder.font = bodyFont
    placeholder.isAccessibilityElement = false; placeholder.translatesAutoresizingMaskIntoConstraints = false
    note.addSubview(placeholder)
    NSLayoutConstraint.activate([placeholder.topAnchor.constraint(equalTo: note.topAnchor, constant: 12),
      placeholder.leadingAnchor.constraint(equalTo: note.leadingAnchor, constant: 13)])
    card.addArrangedSubview(note)
    message.numberOfLines = 0; message.font = chipFont; message.textColor = color("danger"); message.isHidden = true
    card.addArrangedSubview(message)
    save.setTitle("Save", for: .normal); save.titleLabel?.font = font("title", face: "Inter-SemiBold")
    save.backgroundColor = color("saveFill"); save.setTitleColor(color("saveInk"), for: .normal); save.layer.cornerRadius = 12
    save.heightAnchor.constraint(greaterThanOrEqualToConstant: 46).isActive = true
    save.addTarget(self, action: #selector(saveLink), for: .touchUpInside); card.addArrangedSubview(save)
    refreshChoices(); loadSharedLink()
  }
  private var selectedKind: String? {
    guard choiceButtons.count == 2 else { return nil }
    switch (choiceButtons[0].isSelected,choiceButtons[1].isSelected) {
    case (true,true): return "both"
    case (true,false): return "product"
    case (false,true): return "place"
    default: return nil
    }
  }
  @objc private func selectChoice(_ sender: UIButton) {
    guard !saving else { return }; sender.isSelected.toggle(); refreshChoices()
  }
  private func refreshChoices() {
    for (i,button) in choiceButtons.enumerated() {
      let selected = button.isSelected
      button.backgroundColor = color(selected ? "selectionFill" : "surface")
      button.layer.borderColor = color(selected ? "selectionInk" : "border").cgColor
      checks[i].isHidden = !selected; symbols[i].textColor = color(selected ? "selectionInk" : "textMuted")
      button.accessibilityTraits = selected ? [.button,.selected] : [.button]
      button.isEnabled = !saving
    }
    save.isEnabled = url != nil && selectedKind != nil && !saving
    save.alpha = save.isEnabled || saving ? 1 : 0.45
    cancel.isEnabled = !saving; note.isEditable = !saving
  }
  private func loadSharedLink() {
    let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
    guard let provider = providers.first(where: { $0.hasItemConformingToTypeIdentifier(UTType.url.identifier) || $0.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) }) else { message.isHidden = false; message.text = "That share does not contain a web link."; return }
    let type = provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) ? UTType.url.identifier : UTType.plainText.identifier
    provider.loadItem(forTypeIdentifier: type, options: nil) { value, _ in
      let raw = (value as? URL)?.absoluteString ?? (value as? String) ?? (value as? NSAttributedString)?.string ?? (value as? Data).flatMap { String(data: $0, encoding: .utf8) } ?? ""
      let parsed = Self.validatedURL(raw)
      DispatchQueue.main.async {
        self.url = parsed; self.refreshChoices()
        self.message.text = "That share does not contain a supported web link."; self.message.isHidden = parsed != nil
      }
    }
  }
  func textViewDidChange(_ textView: UITextView) { placeholder.isHidden = !textView.text.isEmpty }
  func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
    guard let r = Range(range, in: textView.text) else { return false }
    return textView.text.replacingCharacters(in: r, with: text).unicodeScalars.count <= 280
  }
  @objc private func saveLink() {
    guard !saving, let url, let kind = selectedKind else { return }
    saving = true; view.endEditing(true); refreshChoices(); save.setTitle("Saving…", for: .normal); message.isHidden = true
    let text = note.text.trimmingCharacters(in: .whitespacesAndNewlines)
    let intent: [String: Any] = ["kind": kind, "note": text.isEmpty ? NSNull() : text as Any]
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        try ShareCore.shared.capture(url: url, intent: intent)
        try? ShareCore.shared.deliver()
        DispatchQueue.main.async {
          self.save.setTitle("Saved to Mystash", for: .normal)
          UIAccessibility.post(notification: .announcement, argument: "Saved to Mystash")
          DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { self.extensionContext?.completeRequest(returningItems: nil) }
        }
      } catch { DispatchQueue.main.async {
        self.saving = false; self.refreshChoices(); self.message.text = "Couldn’t save. Try again."; self.message.isHidden = false
        self.save.setTitle("Save", for: .normal); UIAccessibility.post(notification: .announcement, argument: self.message.text)
      } }
    }
  }
  @objc private func close() { extensionContext?.completeRequest(returningItems: nil) }
  static func validatedURL(_ raw: String) -> String? {
    return ShareCore.validatedURL(raw)
  }
}
