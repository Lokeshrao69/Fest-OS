-- BST: how many minutes late the concerts are running. NULL means nobody has reported it.
ALTER TABLE festivals ADD COLUMN bst_minutes int CHECK (bst_minutes BETWEEN 0 AND 600),
  ADD COLUMN bst_set_at timestamptz, ADD COLUMN bst_set_by text;
