use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Edge {
    pub from: usize,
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
}

#[derive(Default)]
pub struct Layout {
    lanes: Vec<Option<Lane>>,
    next_color: usize,
}

impl Layout {
    fn position_of(&self, hash: &str) -> Option<usize> {
        self.lanes
            .iter()
            .position(|lane| lane.as_ref().is_some_and(|l| l.awaits == hash))
    }

    fn take_color(&mut self) -> usize {
        self.next_color += 1;
        self.next_color - 1
    }

    fn occupy(&mut self, awaits: &str, color: usize) -> usize {
        let lane = Some(Lane {
            awaits: awaits.to_string(),
            color,
        });
        match self.lanes.iter().position(Option::is_none) {
            Some(free) => {
                self.lanes[free] = lane;
                free
            }
            None => {
                self.lanes.push(lane);
                self.lanes.len() - 1
            }
        }
    }

    /// Places the next commit. Commits must arrive with every child before its parents.
    /// The returned edges run from this row to the one below it.
    pub fn place(&mut self, hash: &str, parents: &[String]) -> Row {
        let lane = match self.position_of(hash) {
            Some(lane) => lane,
            None => {
                let color = self.take_color();
                self.occupy(hash, color)
            }
        };
        let color = self.lanes[lane]
            .take()
            .expect("the commit's lane is occupied")
            .color;

        let mut edges: Vec<Edge> = self
            .lanes
            .iter()
            .enumerate()
            .filter_map(|(index, passing)| {
                passing.as_ref().map(|l| Edge {
                    from: index,
                    to: index,
                    color: l.color,
                })
            })
            .collect();

        for (index, parent) in parents.iter().enumerate() {
            let edge = match (self.position_of(parent), index) {
                // The leftmost line keeps its lane, so the branch to its right bends in to join it.
                (Some(right), 0) if right > lane => {
                    self.lanes[right] = None;
                    self.lanes[lane] = Some(Lane {
                        awaits: parent.clone(),
                        color,
                    });
                    for passing in edges.iter_mut().filter(|e| e.from == right) {
                        passing.to = lane;
                    }
                    Edge {
                        from: lane,
                        to: lane,
                        color,
                    }
                }
                (Some(to), 0) => Edge {
                    from: lane,
                    to,
                    color,
                },
                (Some(to), _) => {
                    let color = self.lanes[to]
                        .as_ref()
                        .expect("the parent's lane is occupied")
                        .color;
                    Edge {
                        from: lane,
                        to,
                        color,
                    }
                }
                (None, 0) => {
                    self.lanes[lane] = Some(Lane {
                        awaits: parent.clone(),
                        color,
                    });
                    Edge {
                        from: lane,
                        to: lane,
                        color,
                    }
                }
                (None, _) => {
                    let color = self.take_color();
                    let to = self.occupy(parent, color);
                    Edge {
                        from: lane,
                        to,
                        color,
                    }
                }
            };
            edges.push(edge);
        }
        Row { lane, color, edges }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layout(commits: &[(&str, &[&str])]) -> Vec<Row> {
        let mut layout = Layout::default();
        commits
            .iter()
            .map(|(hash, parents)| {
                let parents: Vec<String> = parents.iter().map(|p| p.to_string()).collect();
                layout.place(hash, &parents)
            })
            .collect()
    }

    fn lines(row: &Row) -> Vec<(usize, usize)> {
        row.edges.iter().map(|e| (e.from, e.to)).collect()
    }

    #[test]
    fn linear_history_stays_in_one_lane() {
        let rows = layout(&[("c", &["b"]), ("b", &["a"]), ("a", &[])]);
        assert!(rows.iter().all(|r| r.lane == 0 && r.color == 0));
        assert_eq!(lines(&rows[0]), [(0, 0)]);
        assert!(rows[2].edges.is_empty());
    }

    #[test]
    fn merge_opens_a_lane_and_the_branch_point_closes_it() {
        let rows = layout(&[
            ("merge", &["main", "topic"]),
            ("topic", &["base"]),
            ("main", &["base"]),
            ("base", &[]),
        ]);
        assert_eq!(lines(&rows[0]), [(0, 0), (0, 1)]);
        assert_eq!((rows[1].lane, rows[2].lane), (1, 0));
        assert_eq!(lines(&rows[2]), [(1, 0), (0, 0)]);
        assert_eq!((rows[3].lane, rows[3].color), (0, rows[2].color));
        assert_ne!(rows[1].color, rows[2].color);
    }

    #[test]
    fn freed_lane_is_reused_by_an_unrelated_tip() {
        let rows = layout(&[("x", &[]), ("y", &["z"]), ("z", &[])]);
        assert_eq!(rows[1].lane, 0);
        assert_ne!(rows[0].color, rows[1].color);
    }

    #[test]
    fn octopus_merge_gets_a_lane_per_parent() {
        let rows = layout(&[("m", &["a", "b", "c"])]);
        assert_eq!(lines(&rows[0]), [(0, 0), (0, 1), (0, 2)]);
    }
}
