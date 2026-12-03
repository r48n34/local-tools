import { Container, Text } from "@mantine/core";
import { IconKey } from "@tabler/icons-react";
import { Helmet } from "react-helmet-async";
import PasswordGeneratorComp from "../../components/tools/PasswordGenerator/PasswordGeneratorComp";

function PasswordGenerator() {
    return (
        <>
            <Helmet>
                <title>Password Generator | Local Tools</title>
            </Helmet>

            <Container size={"lg"}>
                <Text ta={"center"} fz={38} fw={300} mb={32} mt={12}>
                    <IconKey size={30} /> Password Generator
                </Text>

                <Text ta={"center"} fz={22} fw={300} mt={-34} c="dimmed">
                    Create a strong random password without sending it anywhere
                </Text>

                <PasswordGeneratorComp />
            </Container>
        </>
    );
}

export default PasswordGenerator;
