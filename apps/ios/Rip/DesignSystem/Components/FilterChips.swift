import SwiftUI

/// One option in a row of filter chips (Vault categories, wallet activity, collection). The capsule
/// is 32 pt to match the web's chips, the hit area a full 44 pt.
struct FilterChip: View {
    let label: String
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(label)
                .font(.ripSubheadline.weight(.medium))
                .foregroundStyle(selected ? Theme.textPrimary : Theme.textSecondary)
                .lineLimit(1)
                .padding(.horizontal, 14)
                .frame(minHeight: 32)
                .background(Capsule().fill(selected ? Theme.line : Theme.surfaceRaised))
                .overlay(Capsule().strokeBorder(Theme.line))
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? [.isSelected] : [])
    }
}

/// A horizontally scrolling row of chips, one selected. One selection haptic per change.
struct FilterChipRow<ID: Hashable>: View {
    let options: [(id: ID, label: String)]
    @Binding var selection: ID
    var inset: CGFloat = Theme.margin

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 6) {
                ForEach(options, id: \.id) { option in
                    FilterChip(label: option.label, selected: selection == option.id) { selection = option.id }
                }
            }
            .padding(.horizontal, inset)
        }
        .scrollIndicators(.hidden)
        .sensoryFeedback(.selection, trigger: selection)
    }
}
