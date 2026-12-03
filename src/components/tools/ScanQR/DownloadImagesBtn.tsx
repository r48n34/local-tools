import { ActionIcon, Tooltip } from "@mantine/core";
import { IconArrowBarToDown } from "@tabler/icons-react";

import { toDownloadFile } from "../../../utils/downloadFile";

type DownloadImagesBtnProps = {
    imgSrc: string;
    fileName: string;
};

function DownloadImagesBtn({ imgSrc, fileName }: DownloadImagesBtnProps) {
    if (imgSrc === "") {
        return null;
    }

    return (
        <Tooltip label="Download image">
            <ActionIcon
                variant="light"
                aria-label={`Download ${fileName}`}
                onClick={() => toDownloadFile(imgSrc, fileName)}
            >
                <IconArrowBarToDown size="1.125rem" />
            </ActionIcon>
        </Tooltip>
    );
}

export default DownloadImagesBtn;
