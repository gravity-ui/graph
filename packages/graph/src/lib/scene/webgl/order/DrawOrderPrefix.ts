/** A pass whose visible roots must retain their relative order and precede every other visible root. */
export class DrawOrderPrefix {
  private readonly ranks = new Map<string, number>();

  private constructor(
    private readonly members: string[],
    private readonly others: Set<string>,
    private firstOther?: string
  ) {
    members.forEach((id, rank) => this.ranks.set(id, rank));
  }

  /** Capture the visible roots when choosing the pass. Changes to its participants require a new snapshot. */
  public static capture(
    roots: Iterable<string>,
    participates: (id: string) => boolean,
    keyOf: (id: string) => number
  ): DrawOrderPrefix | undefined {
    const members: string[] = [];
    const others = new Set<string>();
    let firstOther: string | undefined;
    let firstOtherKey = Infinity;
    let lastMemberKey = -Infinity;
    for (const id of roots) {
      const key = keyOf(id);
      if (!Number.isFinite(key)) return undefined;
      if (participates(id)) {
        members.push(id);
        lastMemberKey = Math.max(lastMemberKey, key);
      } else {
        others.add(id);
        if (key < firstOtherKey) {
          firstOther = id;
          firstOtherKey = key;
        }
      }
      if (lastMemberKey >= firstOtherKey) return undefined;
    }
    if (!members.length) return undefined;
    members.sort((a, b) => keyOf(a) - keyOf(b));
    return new DrawOrderPrefix(members, others, firstOther);
  }

  /** A root outside the captured visible set can still own physical records in the pass's batches. */
  public participates(id: string): boolean | undefined {
    if (this.ranks.has(id)) return true;
    if (this.others.has(id)) return false;
    return undefined;
  }

  /** A newly visible outside root must join the next update so its final depth is checked. */
  public setOtherVisible(id: string, visible: boolean): boolean {
    if (!visible) {
      this.others.delete(id);
      if (this.firstOther === id) this.firstOther = undefined;
      return false;
    }
    if (this.others.has(id)) return false;
    this.others.add(id);
    return true;
  }

  /** Check moved roots and newly visible outside roots. Other numeric keys can change without altering their order. */
  public update(moved: readonly string[], keyOf: (id: string) => number): "unchanged" | "reordered" | "interleaved" {
    const last = this.members.length - 1;
    const previousLast = this.members[last];
    let reordered = false;
    let movedMembers = 0;
    let memberRank = 0;
    for (const id of moved) {
      const rank = this.ranks.get(id);
      if (rank === undefined) continue;
      movedMembers++;
      memberRank = rank;
      const key = keyOf(id);
      if ((rank > 0 && keyOf(this.members[rank - 1]) >= key) || (rank < last && key >= keyOf(this.members[rank + 1])))
        reordered = true;
    }
    if (reordered) {
      if (movedMembers === 1) this.moveMember(memberRank, keyOf);
      else {
        this.members.sort((a, b) => keyOf(a) - keyOf(b));
        this.members.forEach((id, rank) => this.ranks.set(id, rank));
      }
    }

    const lastKey = keyOf(this.members[last]);
    if (this.firstOther !== undefined && moved.includes(this.firstOther)) this.firstOther = undefined;
    for (const id of moved) {
      if (!this.others.has(id)) continue;
      const key = keyOf(id);
      if (key <= lastKey) return "interleaved";
      if (this.firstOther !== undefined && key < keyOf(this.firstOther)) this.firstOther = id;
    }
    if (this.others.size && (this.members[last] !== previousLast || moved.includes(previousLast))) {
      // The old first outside root may have moved up. Find its replacement only when a member reaches the boundary.
      if (this.firstOther === undefined) {
        for (const id of this.others) {
          if (this.firstOther === undefined || keyOf(id) < keyOf(this.firstOther)) this.firstOther = id;
        }
      }
      if (this.firstOther !== undefined && lastKey >= keyOf(this.firstOther)) return "interleaved";
    }
    return reordered ? "reordered" : "unchanged";
  }

  /** All other members remain sorted. Repair ranks only along the interval the moving member crossed. */
  private moveMember(rank: number, keyOf: (id: string) => number): void {
    const id = this.members[rank];
    const key = keyOf(id);
    let low = 0;
    let high = this.members.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = this.members[mid < rank ? mid : mid + 1];
      if (keyOf(candidate) < key) low = mid + 1;
      else high = mid;
    }
    const step = low > rank ? 1 : -1;
    for (let i = rank; i !== low; i += step) {
      this.members[i] = this.members[i + step];
      this.ranks.set(this.members[i], i);
    }
    this.members[low] = id;
    this.ranks.set(id, low);
  }
}
