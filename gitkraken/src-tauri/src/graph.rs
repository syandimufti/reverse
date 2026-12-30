use serde::Serialize;

/// A line from one row to the next: sideways to `via`, down, then sideways to `to`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Edge {
    pub from: usize,
    pub via: usize,
    pub to: usize,
    pub color: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Row {
    pub lane: usize,
    pub color: usize,
    pub edges: Vec<Edge>,
}

struct Lane {
    awaits: String,
    color: usize,
    /// A pinned lane is kept free, and stays invisible until something connects to it.
    reserved: bool,
}

#[derive(Default)]
pub struct Layout {
    lanes: Vec<Option<Lane>>,
    next_color: usize,
}

impl Layout {
    /// Keeps the leftmost lane for the branch that ends at `hash`.
    pub fn pin(&mut self, hash: &str) {
        let color = self.take_color();
        self.lanes.push(Some(Lane {
            awaits: hash.to_string(),
            color,
            reserved: true,
        }));
    }

    fn take_color(&mut self) -> usize {
        self.next_color += 1;
        self.next_color - 1
    }

    fn occupy(&mut self, awaits: &str) -> (usize, usize) {
        let color = self.take_color();
        let lane = Some(Lane {
            awaits: awaits.to_string(),
            color,
            reserved: false,
        });
        match self.lanes.iter().position(Option::is_none) {
            Some(free) => {
                self.lanes[free] = lane;
                (free, color)
            }
            None => {
                self.lanes.push(lane);
                (self.lanes.len() - 1, color)
            }
        }
    }

    /// Places the next commit below `previous`. Every child must come before its parents.
    pub fn place(&mut self, hash: &str, parents: &[String], previous: Option<&mut Row>) -> Row {
        let mut waiting = Vec::new();
        for (index, lane) in self.lanes.iter().enumerate() {
            if let Some(lane) = lane.as_ref().filter(|lane| lane.awaits == hash) {
                waiting.push((index, lane.color));
            }
        }
        if waiting.is_empty() {
            waiting.push(self.occupy(hash));
        }
        let (lane, color) = waiting[0];
        if let Some(previous) = previous {
            for edge in &mut previous.edges {
                if waiting.iter().any(|(index, _)| *index == edge.via) {
                    edge.to = lane;
                }
            }
        }
        for (index, _) in waiting {
            self.lanes[index] = None;
        }

        let mut edges = Vec::new();
        for (index, passing) in self.lanes.iter().enumerate() {
            if let Some(passing) = passing.as_ref().filter(|lane| !lane.reserved) {
                edges.push(Edge {
                    from: index,
                    via: index,
                    to: index,
                    color: passing.color,
                });
            }
        }
        for (index, parent) in parents.iter().enumerate() {
            let (via, color) = if index == 0 {
                self.lanes[lane] = Some(Lane {
                    awaits: parent.clone(),
                    color,
                    reserved: false,
                });
                (lane, color)
            } else {
                self.join(parent)
            };
            edges.push(Edge {
                from: lane,
                via,
                to: via,
                color,
            });
        }
        Row { lane, color, edges }
    }

    fn join(&mut self, parent: &str) -> (usize, usize) {
        for (index, lane) in self.lanes.iter_mut().enumerate() {
            if let Some(lane) = lane.as_mut().filter(|lane| lane.awaits == parent) {
                lane.reserved = false;
                return (index, lane.color);
            }
        }
        self.occupy(parent)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layout(pinned: Option<&str>, commits: &[(&str, &[&str])]) -> Vec<Row> {
        let mut layout = Layout::default();
        if let Some(hash) = pinned {
            layout.pin(hash);
        }
        let mut rows: Vec<Row> = Vec::new();
        for (hash, parents) in commits {
            let parents: Vec<String> = parents.iter().map(|p| p.to_string()).collect();
            let row = layout.place(hash, &parents, rows.last_mut());
            rows.push(row);
        }
        rows
    }

    fn lines(row: &Row) -> Vec<(usize, usize, usize)> {
        row.edges.iter().map(|e| (e.from, e.via, e.to)).collect()
    }

    #[test]
    fn linear_history_stays_in_one_lane() {
        let rows = layout(None, &[("c", &["b"]), ("b", &["a"]), ("a", &[])]);
        assert!(rows.iter().all(|r| r.lane == 0 && r.color == 0));
        assert_eq!(lines(&rows[0]), [(0, 0, 0)]);
        assert!(rows[2].edges.is_empty());
    }

    #[test]
    fn branch_runs_down_to_the_commit_it_started_from() {
        let rows = layout(
            None,
            &[
                ("merge", &["main", "topic"]),
                ("topic", &["base"]),
                ("main", &["base"]),
                ("base", &[]),
            ],
        );
        assert_eq!(lines(&rows[0]), [(0, 0, 0), (0, 1, 1)]);
        assert_eq!((rows[1].lane, rows[2].lane, rows[3].lane), (1, 0, 0));
        assert_eq!(lines(&rows[2]), [(1, 1, 0), (0, 0, 0)]);
        assert_eq!(rows[3].color, rows[2].color);
        assert_ne!(rows[1].color, rows[2].color);
    }

    #[test]
    fn merging_the_next_commit_bends_out_and_back() {
        let rows = layout(
            None,
            &[
                ("m", &["b", "x"]),
                ("x", &["b"]),
                ("n", &["b", "b2"]),
                ("b2", &["b"]),
                ("b", &[]),
            ],
        );
        assert_eq!(rows[4].lane, 0);
        assert!(rows[3].edges.iter().all(|e| e.to == 0));
    }

    #[test]
    fn freed_lane_is_reused_by_an_unrelated_tip() {
        let rows = layout(None, &[("x", &[]), ("y", &["z"]), ("z", &[])]);
        assert_eq!(rows[1].lane, 0);
        assert_ne!(rows[0].color, rows[1].color);
    }

    #[test]
    fn pinned_branch_keeps_the_left_lane_without_a_line_above_it() {
        let rows = layout(
            Some("main"),
            &[("topic", &["base"]), ("main", &["base"]), ("base", &[])],
        );
        assert_eq!((rows[0].lane, rows[1].lane, rows[2].lane), (1, 0, 0));
        assert_eq!(lines(&rows[0]), [(1, 1, 1)]);
        let rows = layout(Some("main"), &[("topic", &["main"]), ("main", &[])]);
        assert_eq!(lines(&rows[0]), [(1, 1, 0)]);
    }
}
