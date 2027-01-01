# Rich auction descriptions

The owner approved a free, open-source Quill editor for auction descriptions with headings,
bold, italic, underline, bullet and numbered lists, links and clear formatting. Existing plain
descriptions remain readable. The connected bidder auction view renders supported formatting.
The separate sample catalogue remains a sample-data workflow.

The nullable description string carries marked Quill text operations for formatted content.
The API validates the supported formats and link schemes; bidders render validated operations as
React elements. Image, video and formula embeds are excluded. Staff and public auction access,
database privileges and audit behavior are unchanged.

Approved test seams: staff editor and save workflow; authenticated auction HTTP save and read;
connected bidder rendering and existing plain descriptions. See
[verification evidence](../../docs/evidence/auction-rich-descriptions/local-verification.md).
