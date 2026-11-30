import { Schema } from "effect";

export class ProjectNotFound extends Schema.TaggedError<ProjectNotFound>()(
	"ProjectNotFound",
	{
		project: Schema.String,
	},
) {}

/** GitLab answers 409 when an open MR already exists for the source branch. */
export class MergeRequestAlreadyExists extends Schema.TaggedError<MergeRequestAlreadyExists>()(
	"MergeRequestAlreadyExists",
	{ project: Schema.String, sourceBranch: Schema.String },
) {}

/** Anything unexpected: network failure, timeout, unhandled status, or a body that doesn't decode. */
export class GitLabError extends Schema.TaggedError<GitLabError>()(
	"GitLabError",
	{
		cause: Schema.Defect(),
	},
) {}
